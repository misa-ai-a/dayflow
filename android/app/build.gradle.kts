import java.io.File

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// Release signing reads key material from the environment so no key is ever
// committed. CI fills these from repository secrets; see README.md.
val releaseStorePath: String? = System.getenv("DAYFLOW_KEYSTORE")
val releaseStorePassword: String? = System.getenv("DAYFLOW_STORE_PASSWORD")
val releaseKeyAlias: String? = System.getenv("DAYFLOW_KEY_ALIAS")
val releaseKeyPassword: String? = System.getenv("DAYFLOW_KEY_PASSWORD")
val canSignRelease: Boolean = releaseStorePath != null && File(releaseStorePath).exists()

android {
    namespace = "example.dayflow"
    compileSdk = 35

    defaultConfig {
        applicationId = "example.dayflow" // change before any distribution
        minSdk = 21
        targetSdk = 35
        versionCode = 28
        versionName = "1.5.23"
    }

    signingConfigs {
        if (canSignRelease) {
            create("release") {
                storeFile = File(releaseStorePath!!)
                storePassword = releaseStorePassword
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPassword
                // v1 for API 21-23, v2 for API 24+, v3 for key rotation on API 28+.
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            if (canSignRelease) {
                signingConfig = signingConfigs.getByName("release")
            }
            // No signing material in the repository; the release key lives in
            // repository secrets only. See README.md.
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    // The web build is the app: it is copied into assets, not fetched.
    sourceSets["main"].assets.srcDir("../../web")
}

dependencies {
    // WebViewAssetLoader only. No network libraries, no analytics.
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("androidx.core:core:1.13.1")
    implementation("androidx.documentfile:documentfile:1.0.1")
}
