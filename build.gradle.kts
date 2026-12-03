plugins {
    kotlin("jvm") version "2.4.21"
    application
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
        // DocType 目录中的测试文件不得进入生产代码。
        kotlin.exclude("**/*Test.kt")
    }
    test {
        // 业务目录与标准测试目录共用 test source set；只编译测试命名的 Kotlin 文件。
        kotlin.srcDir("apps")
        kotlin.include("**/*Test.kt")
    }
}

tasks.processResources {
    from("apps") {
        include("**/*.json")
        into("apps")
    }
}

tasks.test {
    useJUnitPlatform()
}

// Windows Git Bash 下确保 JavaExec 子进程的标准输出和错误输出使用 UTF-8。
tasks.named<JavaExec>("run") {
    jvmArgs(
        "-Dfile.encoding=UTF-8",
        "-Dsun.stdout.encoding=UTF-8",
        "-Dsun.stderr.encoding=UTF-8"
    )
}
