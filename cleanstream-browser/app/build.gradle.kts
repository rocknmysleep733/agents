plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.cleanstream.browser"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.cleanstream.browser.captions"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.3.0-captions"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlin {
        compilerOptions {
            jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.17.0")
    implementation("androidx.activity:activity-ktx:1.13.1")
    implementation("org.mozilla.geckoview:geckoview-arm64-v8a:149.0.20260330092855")
}
