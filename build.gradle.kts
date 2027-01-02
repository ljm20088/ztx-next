import java.util.zip.ZipFile

plugins {
    alias(libs.plugins.kotlin.jvm)
    alias(libs.plugins.ktlint)
    alias(libs.plugins.detekt)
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
    testImplementation(platform(libs.testcontainers.bom))
    testImplementation(libs.testcontainers.junit.jupiter)
    testImplementation(libs.testcontainers.postgresql)
}

application {
    mainClass.set("com.ztx.erp.MainKt")
}

detekt {
    // 首批仅验证插件与当前 Kotlin / Gradle 组合；基线建立前不阻断既有构建。
    ignoreFailures = true
    basePath.set(projectDir)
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
    dependsOn(tasks.classes)
    group = "ztx"
    description = "生成 ZTX 业务演示数据（仅允许本机开发数据库）"
    classpath = sourceSets.main.get().runtimeClasspath
    mainClass.set("com.ztx.erp.demo.DemoDatasetMainKt")
    args("seed")
    providers.gradleProperty("tenantCode").orNull?.let { args(it) }
}

tasks.register<JavaExec>("demoDataReset") {
    dependsOn(tasks.classes)
    group = "ztx"
    description = "重置 ZTX 业务演示数据（仅删除登记的数据）"
    classpath = sourceSets.main.get().runtimeClasspath
    mainClass.set("com.ztx.erp.demo.DemoDatasetMainKt")
    args("reset")
    providers.gradleProperty("tenantCode").orNull?.let { args(it) }
}

abstract class VerifyProductionJar : org.gradle.api.DefaultTask() {
    @get:org.gradle.api.tasks.InputFiles
    @get:org.gradle.api.tasks.PathSensitive(org.gradle.api.tasks.PathSensitivity.RELATIVE)
    abstract val testClassesDirs: org.gradle.api.file.ConfigurableFileCollection

    @get:org.gradle.api.tasks.InputFile
    @get:org.gradle.api.tasks.PathSensitive(org.gradle.api.tasks.PathSensitivity.NONE)
    abstract val productionJar: org.gradle.api.file.RegularFileProperty

    @org.gradle.api.tasks.TaskAction
    fun verify() {
        val testClassPaths = testClassesDirs.files
            .flatMap { outputDir ->
                outputDir.walkTopDown()
                    .filter { it.isFile && it.extension == "class" }
                    .map { it.relativeTo(outputDir).invariantSeparatorsPath }
                    .toList()
            }
            .toSet()
        val packagedClassPaths = ZipFile(productionJar.get().asFile).use { archive ->
            archive.entries().asSequence()
                .filter { !it.isDirectory && it.name.endsWith(".class") }
                .map { it.name }
                .toSet()
        }
        val leakedClasses = testClassPaths.intersect(packagedClassPaths)
        check(leakedClasses.isEmpty()) {
            "生产 JAR 不得包含 test source set 类：${leakedClasses.sorted().joinToString()}"
        }
    }
}

tasks.register<VerifyProductionJar>("verifyProductionJar") {
    group = "verification"
    description = "验证生产 JAR 不包含 test source set 编译产物"
    dependsOn(tasks.jar, tasks.testClasses)
    testClassesDirs.from(sourceSets.test.get().output.classesDirs)
    productionJar.set(tasks.jar.flatMap { it.archiveFile })
}

tasks.withType<Test>().configureEach {
    testLogging {
        events("failed")
        exceptionFormat = org.gradle.api.tasks.testing.logging.TestExceptionFormat.FULL
        showCauses = true
        showStackTraces = true
    }
}

tasks.test {
    useJUnitPlatform()
    if (providers.gradleProperty("skipFastTests").isPresent) {
        exclude("**/PgDocumentStoreTest.class", "**/SchemaSynchronizerPostgresTest.class")
    }
}

tasks.register<Test>("fastTest") {
    group = "verification"
    description = "运行 PostgreSQL 快速集成测试（Testcontainers）"
    dependsOn(tasks.testClasses)
    val testSourceSet = sourceSets.test.get()
    testClassesDirs = testSourceSet.output.classesDirs
    classpath = testSourceSet.runtimeClasspath
    useJUnitPlatform()
    filter {
        includeTestsMatching("com.ztx.erp.PgDocumentStoreTest")
        includeTestsMatching("com.ztx.erp.SchemaSynchronizerPostgresTest")
    }
}

// Windows Git Bash 下所有 JavaExec 子进程统一使用 UTF-8，避免 run 与演示数据任务输出不一致。
tasks.withType<JavaExec>().configureEach {
    jvmArgs(
        "-Dfile.encoding=UTF-8",
        "-Dsun.stdout.encoding=UTF-8",
        "-Dsun.stderr.encoding=UTF-8",
    )
}
