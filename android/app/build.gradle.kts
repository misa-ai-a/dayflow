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
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    sourceSets["main"].assets.srcDir("../../web")
}

dependencies {
    implementation("androidx.webkit:webkit:1.12.1")
}
