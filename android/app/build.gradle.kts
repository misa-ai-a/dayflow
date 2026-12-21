plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "example.dayflow"
    compileSdk = 35

    defaultConfig {
        applicationId = "example.dayflow" // change before any distribution
        minSdk = 21
        targetSdk = 35
        versionCode = 2
        versionName = "1.1.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Signing material is never committed. Configure it in the owner's
            // environment only; see docs/RELEASE.md.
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
}
