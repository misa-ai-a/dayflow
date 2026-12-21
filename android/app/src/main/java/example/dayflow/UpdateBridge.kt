package example.dayflow

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.documentfile.provider.DocumentFile
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

/**
 * In-app update: check, download, keep, install.
 *
 * The page calls startCheck() / downloadAndInstall() / listDownloads() etc.;
 * results come back as window.__dayflowUpdate(method, payload). Network and
 * file work runs on a worker thread, so nothing blocks the WebView.
 *
 * Where an APK is saved is the user's choice: the app's own cache by default,
 * or a folder picked through Android's folder picker (a Storage Access
 * Framework tree with persisted permission). If that permission is lost, the
 * bridge falls back to app storage and says so instead of failing silently.
 *
 * The version that counts is the one inside the APK: every download is opened
 * with PackageManager.getPackageArchiveInfo and its package name and versionCode
 * are checked before it is listed or installed. A tag cannot install an older
 * build.
 */
class UpdateBridge(
    private val activity: Activity,
    private val webView: WebView
) {
    companion object {
        const val TAG = "DAYFLOW-UPDATE"
        private const val APK_MIME = "application/vnd.android.package-archive"
        private const val CONNECT_TIMEOUT_MS = 8000
        private const val READ_TIMEOUT_MS = 20000
        private const val DEFAULT_REPO = "misa-ai-a/dayflow"
        private const val PREFS = "dayflow-updates"
        private const val KEY_TREE = "treeUri"
        private const val KEY_INDEX = "downloads"
        private const val CACHE_DIR = "updates"
        private const val TREE_REQUEST = 4711
    }

    private val io = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    @Volatile private var cancelRequested = false
    @Volatile private var activeConnection: HttpURLConnection? = null

    private val prefs get() = activity.getSharedPreferences(PREFS, Activity.MODE_PRIVATE)

    // ---- version and permission facts --------------------------------------

    @JavascriptInterface
    fun currentVersionName(): String = try {
        activity.packageManager.getPackageInfo(activity.packageName, 0).versionName ?: ""
    } catch (error: Exception) {
        ""
    }

    @JavascriptInterface
    fun currentVersionCode(): Int = try {
        val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode.toInt() else versionCodeOf(info)
    } catch (error: Exception) {
        0
    }

    @JavascriptInterface
    fun canInstallPackages(): Boolean = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) activity.packageManager.canRequestPackageInstalls() else true
    } catch (error: Exception) {
        false
    }

    @JavascriptInterface
    fun openInstallSettings(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
        return try {
            activity.startActivity(
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + activity.packageName))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
            true
        } catch (error: Exception) {
            try {
                activity.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                true
            } catch (fallback: Exception) {
                false
            }
        }
    }

    // ---- save location ------------------------------------------------------

    /** { mode: "app" | "folder", label, uri } */
    @JavascriptInterface
    fun saveLocation(): String {
        val uri = prefs.getString(KEY_TREE, null)
        if (uri == null) {
            return JSONObject().put("mode", "app").put("label", "App storage").put("uri", "").toString()
        }
        val doc = try { DocumentFile.fromTreeUri(activity, Uri.parse(uri)) } catch (error: Exception) { null }
        if (doc == null || !doc.canWrite()) {
            // Permission gone: forget it and say so, so the page can tell the user.
            prefs.edit().remove(KEY_TREE).apply()
            return JSONObject()
                .put("mode", "app")
                .put("label", "App storage")
                .put("uri", "")
                .put("fellBack", true)
                .put("message", "The chosen folder is no longer accessible, so updates are saved in app storage again.")
                .toString()
        }
        return JSONObject().put("mode", "folder").put("label", doc.name ?: "Chosen folder").put("uri", uri).toString()
    }

    @JavascriptInterface
    fun openFolderPicker(): Boolean {
        return try {
            val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
                addFlags(
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or
                        Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION or
                        Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
                )
            }
            activity.startActivityForResult(intent, TREE_REQUEST)
            true
        } catch (error: Exception) {
            Log.e(TAG, "folder picker unavailable", error)
            false
        }
    }

    @JavascriptInterface
    fun clearFolder() {
        prefs.edit().remove(KEY_TREE).apply()
        emit("location", JSONObject().put("mode", "app").put("label", "App storage").put("uri", ""))
    }

    /** Called from MainActivity.onActivityResult. */
    fun onFolderPicked(uri: Uri?) {
        if (uri == null) {
            emit("location", JSONObject(saveLocation()))
            return
        }
        try {
            activity.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            )
        } catch (error: Exception) {
            Log.w(TAG, "persistable permission refused", error)
        }
        prefs.edit().putString(KEY_TREE, uri.toString()).apply()
        val doc = DocumentFile.fromTreeUri(activity, uri)
        emit(
            "location",
            JSONObject()
                .put("mode", "folder")
                .put("label", doc?.name ?: "Chosen folder")
                .put("uri", uri.toString())
        )
    }

    // ---- check --------------------------------------------------------------

    /** sourceJson: { repo: "owner/name", apkUrl: "https://...", includePrerelease: true } */
    @JavascriptInterface
    fun startCheck(sourceJson: String) {
        if (!busy.compareAndSet(false, true)) {
            emit("error", JSONObject().put("stage", "check").put("message", "A check is already running."))
            return
        }
        io.execute {
            try {
                emit("check", checkForUpdate(sourceJson))
            } catch (error: Throwable) {
                Log.e(TAG, "check failed", error)
                emit("error", JSONObject().put("stage", "check").put("message", describe(error)))
            } finally {
                busy.set(false)
            }
        }
    }

    private fun checkForUpdate(sourceJson: String): JSONObject {
        val source = JSONObject(sourceJson.ifBlank { "{}" })
        val direct = source.optString("apkUrl", "").trim()
        if (direct.isNotEmpty()) {
            return JSONObject().put("mode", "direct").put("apkUrl", direct).put("tag", "").put("version", "")
                .put("prerelease", false).put("checkedAt", System.currentTimeMillis())
        }
        val repo = source.optString("repo", DEFAULT_REPO).ifBlank { DEFAULT_REPO }
        val includePrerelease = source.optBoolean("includePrerelease", true)

        var (status, body) = getJson("https://api.github.com/repos/$repo/releases/latest")
        if (status == 404) {
            // 404 means a private or missing repo, or every release is a prerelease.
            val list = getJson("https://api.github.com/repos/$repo/releases?per_page=20")
            status = list.first
            body = list.second
            if (status == 200) {
                val chosen = pickNewest(JSONArray(body), includePrerelease)
                    ?: throw UpdateException("No release with an APK was found for $repo.")
                return describeRelease(repo, chosen)
            }
        }
        if (status == 404) {
            throw UpdateException("$repo returned 404. A private repository, a missing repository and an empty release list all look like this to an app without a token.")
        }
        if (status == 403 || status == 429) {
            throw UpdateException("GitHub is rate limiting this device (HTTP $status). Try again in a little while.")
        }
        if (status != 200) throw UpdateException("GitHub answered HTTP $status.")
        return describeRelease(repo, JSONObject(body))
    }

    private fun describeRelease(repo: String, release: JSONObject): JSONObject {
        val assets = release.optJSONArray("assets") ?: JSONArray()
        var apkUrl = ""
        var apkName = ""
        var apkSize = 0L
        for (i in 0 until assets.length()) {
            val asset = assets.optJSONObject(i) ?: continue
            val name = asset.optString("name", "")
            if (!name.endsWith(".apk", ignoreCase = true)) continue
            apkUrl = asset.optString("browser_download_url", "")
            apkName = name
            apkSize = asset.optLong("size", 0L)
            break
        }
        if (apkUrl.isEmpty()) throw UpdateException("Release " + release.optString("tag_name", "?") + " has no APK attached.")
        return JSONObject()
            .put("mode", "github")
            .put("repo", repo)
            .put("tag", release.optString("tag_name", ""))
            .put("version", versionFromTag(release.optString("tag_name", "")))
            .put("prerelease", release.optBoolean("prerelease", false))
            .put("apkUrl", apkUrl)
            .put("apkName", apkName)
            .put("apkSize", apkSize)
            .put("checkedAt", System.currentTimeMillis())
    }

    private fun pickNewest(releases: JSONArray, includePrerelease: Boolean): JSONObject? {
        var best: JSONObject? = null
        var bestWeight = -1L
        for (i in 0 until releases.length()) {
            val release = releases.optJSONObject(i) ?: continue
            if (release.optBoolean("draft", false)) continue
            if (!includePrerelease && release.optBoolean("prerelease", false)) continue
            val assets = release.optJSONArray("assets") ?: continue
            var hasApk = false
            for (index in 0 until assets.length()) {
                if ((assets.optJSONObject(index)?.optString("name", "") ?: "").endsWith(".apk", true)) hasApk = true
            }
            if (!hasApk) continue
            val weight = versionWeight(versionFromTag(release.optString("tag_name", "")))
            if (weight > bestWeight) {
                bestWeight = weight
                best = release
            }
        }
        return best
    }

    private fun versionWeight(version: String): Long {
        val parts = version.split(".").map { it.toIntOrNull() ?: 0 }
        return parts.getOrElse(0) { 0 } * 1_000_000L + parts.getOrElse(1) { 0 } * 1000L + parts.getOrElse(2) { 0 }
    }

    private fun versionFromTag(tag: String): String =
        Regex("""(\d+)\.(\d+)(?:\.(\d+))?""").find(tag)?.value ?: ""

    // ---- download -----------------------------------------------------------

    @JavascriptInterface
    fun cancelDownload() {
        cancelRequested = true
        try { activeConnection?.disconnect() } catch (error: Exception) { /* already gone */ }
        emit("cancelling", JSONObject().put("message", "Cancelling…"))
    }

    @JavascriptInterface
    fun downloadAndInstall(apkUrl: String) {
        if (apkUrl.isBlank()) {
            emit("error", JSONObject().put("stage", "download").put("message", "No APK URL to download."))
            return
        }
        if (!canInstallPackages()) {
            emit("needsPermission", JSONObject().put("message", "Android has not allowed DAYFLOW to install apps yet. Allow it, come back, and tap Update again."))
            openInstallSettings()
            return
        }
        if (!busy.compareAndSet(false, true)) {
            emit("error", JSONObject().put("stage", "download").put("message", "An update is already in progress."))
            return
        }
        cancelRequested = false
        io.execute {
            var temp: File? = null
            try {
                temp = downloadToTemp(apkUrl)
                if (cancelRequested) {
                    temp.delete()
                    emit("cancelled", JSONObject().put("message", "Download cancelled."))
                    return@execute
                }
                val entry = store(temp)
                emit("ready", entry)
                install(entry)
            } catch (error: Throwable) {
                temp?.delete()
                if (cancelRequested) emit("cancelled", JSONObject().put("message", "Download cancelled."))
                else {
                    Log.e(TAG, "download/install failed", error)
                    emit("error", JSONObject().put("stage", "download").put("message", describe(error)))
                }
            } finally {
                busy.set(false)
                cancelRequested = false
                activeConnection = null
            }
        }
    }

    private fun downloadToTemp(apkUrl: String): File {
        val dir = File(activity.cacheDir, CACHE_DIR).apply { mkdirs() }
        val temp = File(dir, "download.tmp")
        if (temp.exists()) temp.delete()
        val connection = open(apkUrl)
        activeConnection = connection
        val status = connection.responseCode
        if (status != 200) throw UpdateException("Download failed with HTTP $status.")
        val total = connection.contentLengthLong
        var received = 0L
        var lastReport = 0L
        connection.inputStream.use { input ->
            FileOutputStream(temp).use { output ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    if (cancelRequested) break
                    val read = input.read(buffer)
                    if (read <= 0) break
                    output.write(buffer, 0, read)
                    received += read
                    if (received - lastReport > 512 * 1024) {
                        lastReport = received
                        emit("progress", JSONObject().put("received", received).put("total", total))
                    }
                }
                output.flush()
            }
        }
        connection.disconnect()
        if (cancelRequested) throw UpdateException("cancelled")
        if (!temp.exists() || temp.length() == 0L) throw UpdateException("The download was empty.")
        return temp
    }

    /** Verify the APK, then put it where the user asked and record it in the index. */
    private fun store(temp: File): JSONObject {
        val archive = archiveInfo(temp) ?: throw UpdateException("The downloaded file is not a readable APK.")
        if (archive.first != activity.packageName) {
            throw UpdateException("That APK is for " + archive.first + ", not " + activity.packageName + ".")
        }
        val code = archive.second
        val name = archive.third
        if (code <= currentVersionCode()) {
            throw UpdateException(
                "The release APK is version $code ($name), which is not newer than the installed " +
                    currentVersionCode() + " (" + currentVersionName() + ")."
            )
        }
        val display = "dayflow-$name-$code.apk"
        val location = JSONObject(saveLocation())
        val mode = location.optString("mode", "app")
        val entry = JSONObject()
            .put("id", "dl-" + System.currentTimeMillis())
            .put("versionName", name)
            .put("versionCode", code)
            .put("bytes", temp.length())
            .put("at", System.currentTimeMillis())
            .put("fileName", display)
            .put("location", mode)

        if (mode == "folder") {
            val tree = DocumentFile.fromTreeUri(activity, Uri.parse(location.optString("uri")))
            if (tree != null && tree.canWrite()) {
                val existing = tree.findFile(display)
                existing?.delete()
                val doc = tree.createFile(APK_MIME, display)
                if (doc != null) {
                    activity.contentResolver.openOutputStream(doc.uri)?.use { output ->
                        temp.inputStream().use { input -> input.copyTo(output) }
                    }
                    temp.delete()
                    entry.put("uri", doc.uri.toString())
                } else {
                    entry.put("location", "app")
                }
            } else {
                entry.put("location", "app")
                entry.put("fellBack", true)
            }
        }
        if (entry.optString("location") == "app") {
            val dir = File(activity.cacheDir, CACHE_DIR).apply { mkdirs() }
            val target = File(dir, display)
            if (target.exists()) target.delete()
            temp.renameTo(target)
            entry.put("path", target.absolutePath)
        }
        indexAdd(entry)
        return entry
    }

    // ---- downloads index ----------------------------------------------------

    @JavascriptInterface
    fun listDownloads(): String {
        val array = JSONArray(prefs.getString(KEY_INDEX, "[]"))
        val out = JSONArray()
        for (i in 0 until array.length()) {
            val entry = array.optJSONObject(i) ?: continue
            if (!exists(entry)) continue
            out.put(entry)
        }
        return out.toString()
    }

    @JavascriptInterface
    fun deleteDownload(id: String) {
        val array = JSONArray(prefs.getString(KEY_INDEX, "[]"))
        val kept = JSONArray()
        for (i in 0 until array.length()) {
            val entry = array.optJSONObject(i) ?: continue
            if (entry.optString("id") == id) {
                deleteFile(entry)
            } else {
                kept.put(entry)
            }
        }
        prefs.edit().putString(KEY_INDEX, kept.toString()).apply()
        emit("downloads", JSONArray(listDownloads()))
    }

    @JavascriptInterface
    fun installDownload(id: String) {
        if (!canInstallPackages()) {
            emit("needsPermission", JSONObject().put("message", "Android has not allowed DAYFLOW to install apps yet. Allow it, come back, and tap Install again."))
            openInstallSettings()
            return
        }
        val array = JSONArray(prefs.getString(KEY_INDEX, "[]"))
        for (i in 0 until array.length()) {
            val entry = array.optJSONObject(i) ?: continue
            if (entry.optString("id") != id) continue
            try {
                install(entry)
            } catch (error: Throwable) {
                emit("error", JSONObject().put("stage", "install").put("message", describe(error)))
            }
            return
        }
        emit("error", JSONObject().put("stage", "install").put("message", "That download is no longer on the device."))
    }

    private fun install(entry: JSONObject) {
        val file = materialise(entry)
        val archive = archiveInfo(file) ?: throw UpdateException("The saved APK cannot be read any more.")
        if (archive.second <= currentVersionCode()) {
            throw UpdateException(
                "That APK is version " + archive.second + ", which is not newer than the installed " + currentVersionCode() + "."
            )
        }
        val uri = FileProvider.getUriForFile(activity, activity.packageName + ".fileprovider", file)
        val intent = Intent(Intent.ACTION_VIEW)
            .setDataAndType(uri, APK_MIME)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        activity.startActivity(intent)
        emit("installing", JSONObject().put("versionCode", archive.second).put("versionName", archive.third))
    }

    /** A real file for the installer: either the cached file or a copy of the chosen folder's document. */
    private fun materialise(entry: JSONObject): File {
        val path = entry.optString("path", "")
        if (path.isNotEmpty()) {
            val file = File(path)
            if (file.exists()) return file
        }
        val uri = entry.optString("uri", "")
        if (uri.isNotEmpty()) {
            val dir = File(activity.cacheDir, CACHE_DIR).apply { mkdirs() }
            val copy = File(dir, entry.optString("fileName", "update.apk"))
            activity.contentResolver.openInputStream(Uri.parse(uri))?.use { input ->
                FileOutputStream(copy).use { output -> input.copyTo(output) }
            } ?: throw UpdateException("The saved APK cannot be opened. Its folder permission may have been removed.")
            return copy
        }
        throw UpdateException("That download is no longer on the device.")
    }

    private fun exists(entry: JSONObject): Boolean {
        val path = entry.optString("path", "")
        if (path.isNotEmpty() && File(path).exists()) return true
        val uri = entry.optString("uri", "")
        if (uri.isEmpty()) return false
        return try {
            DocumentFile.fromSingleUri(activity, Uri.parse(uri))?.exists() == true
        } catch (error: Exception) {
            false
        }
    }

    private fun deleteFile(entry: JSONObject) {
        val path = entry.optString("path", "")
        if (path.isNotEmpty()) File(path).delete()
        val uri = entry.optString("uri", "")
        if (uri.isNotEmpty()) {
            try { DocumentFile.fromSingleUri(activity, Uri.parse(uri))?.delete() } catch (error: Exception) { /* gone */ }
        }
    }

    private fun indexAdd(entry: JSONObject) {
        val array = JSONArray(prefs.getString(KEY_INDEX, "[]"))
        val kept = JSONArray()
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            if (item.optString("versionCode") == entry.optString("versionCode")) {
                deleteFile(item)
            } else {
                kept.put(item)
            }
        }
        kept.put(entry)
        prefs.edit().putString(KEY_INDEX, kept.toString()).apply()
    }

    // ---- plumbing -----------------------------------------------------------

    /** Triple(packageName, versionCode, versionName) from the APK's own manifest. */
    private fun archiveInfo(file: File): Triple<String, Int, String>? {
        @Suppress("DEPRECATION")
        val info = activity.packageManager.getPackageArchiveInfo(file.absolutePath, 0) ?: return null
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode.toInt() else versionCodeOf(info)
        return Triple(info.packageName ?: "", code, info.versionName ?: "")
    }

    private fun versionCodeOf(info: android.content.pm.PackageInfo): Int {
        @Suppress("DEPRECATION")
        return info.versionCode
    }

    private fun open(url: String): HttpURLConnection {
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = CONNECT_TIMEOUT_MS
        connection.readTimeout = READ_TIMEOUT_MS
        connection.instanceFollowRedirects = true
        connection.setRequestProperty("User-Agent", "DAYFLOW-Android/" + currentVersionName())
        connection.setRequestProperty("Accept", "application/vnd.github+json, application/octet-stream")
        return connection
    }

    private fun getJson(url: String): Pair<Int, String> {
        val connection = open(url)
        val status = connection.responseCode
        val stream = if (status in 200..299) connection.inputStream else connection.errorStream
        val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
        connection.disconnect()
        return status to body
    }

    /** Plain language for the user; the technical text only goes to logcat. */
    private fun describe(error: Throwable): String = when (error) {
        is UpdateException -> error.message ?: "Update failed."
        is java.net.UnknownHostException -> "Internet se connect nahi ho paya. Net check karke phir try karo."
        is java.net.SocketTimeoutException -> "Connection slow hai ya time out ho gaya. Thodi der baad try karo."
        is java.net.ConnectException -> "Internet se connect nahi ho paya. Net check karke phir try karo."
        is SecurityException -> "Internet se connect nahi ho paya. Net check karke phir try karo."
        is javax.net.ssl.SSLException -> "Secure connection nahi ban paya. Thodi der baad try karo."
        else -> {
            val text = error.message ?: ""
            when {
                text.contains("Permission denied", ignoreCase = true) -> "Internet se connect nahi ho paya. Net check karke phir try karo."
                text.contains("Unable to resolve host", ignoreCase = true) -> "Internet se connect nahi ho paya. Net check karke phir try karo."
                else -> "Update check nahi ho paya. Thodi der baad try karo."
            }
        }
    }

    private fun emit(method: String, payload: Any) {
        val script = "window.__dayflowUpdate && window.__dayflowUpdate(" +
            JSONObject.quote(method) + ", " + payload.toString() + ");"
        webView.post { webView.evaluateJavascript(script, null) }
    }

    private class UpdateException(message: String) : Exception(message)
}
