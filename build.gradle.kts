plugins {
    alias(libs.plugins.kotlin.jvm)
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
    testRuntimeOnly(libs.junit.platform.launcher)
    testImplementation(libs.vertx.web.client)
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

tasks.register<JavaExec>("demoDataSeed") {
    group = "ztx"
    description = "生成 ZTX 业务演示数据（仅允许本机开发数据库）"
    classpath = sourceSets.main.get().runtimeClasspath
    mainClass.set("com.ztx.erp.demo.DemoDatasetMainKt")
    args("seed")
    providers.gradleProperty("tenantCode").orNull?.let { args(it) }
}

tasks.register<JavaExec>("demoDataReset") {
    group = "ztx"
    description = "重置 ZTX 业务演示数据（仅删除登记的数据）"
    classpath = sourceSets.main.get().runtimeClasspath
    mainClass.set("com.ztx.erp.demo.DemoDatasetMainKt")
    args("reset")
    providers.gradleProperty("tenantCode").orNull?.let { args(it) }
}

tasks.register<JavaExec>("demoTenantSeed") {
    group = "ztx"
    description = "创建隔离的 ZTX 演示租户并初始化管理员及业务数据（仅限本机开发环境）"
    classpath = sourceSets.main.get().runtimeClasspath
    mainClass.set("com.ztx.erp.demo.DemoTenantDatasetMainKt")
    args("seed")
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
