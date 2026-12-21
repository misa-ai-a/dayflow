plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}
android {
    namespace = "example.dayflow"
    compileSdk = 35
    defaultConfig {
        applicationId = "example.dayflow"
        minSdk = 21
        targetSdk = 35
        versionCode = 1
        versionName = "0.1"
    }
    sourceSets["main"].assets.srcDir("../../web")
}
