plugins {
    kotlin("jvm") version "2.4.21"
    application
    id("org.jlleitschuh.gradle.ktlint") version "13.1.0"
}

group = "com.ztx"
version = "0.1.0-SNAPSHOT"

kotlin {
    jvmToolchain(21)
}

dependencies {
    implementation(libs.vertx.core)
    implementation(libs.vertx.web)
    implementation(libs.vertx.pg.client)
    implementation(libs.flyway.core)
    implementation(libs.snakeyaml)
    runtimeOnly(libs.flyway.postgresql)
    runtimeOnly(libs.postgresql.driver)
    testImplementation(libs.junit.jupiter)
    testRuntimeOnly("org.junit.platform:junit-platform-launcher:1.14.1")
    testImplementation("io.vertx:vertx-web-client:5.2.3")
}

application {
    mainClass.set("com.ztx.erp.MainKt")
}

sourceSets {
    main {
        kotlin.srcDir("apps")
    }
}

tasks.processResources {
    from("apps") {
        include("**/*.json")
        include("**/*.feature")
        into("apps")
    }
}

tasks.test {
    useJUnitPlatform()
}

ktlint {
    version.set("1.5.0")
}
