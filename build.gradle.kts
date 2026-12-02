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
        // 仅把业务目录中以 Test.kt 结尾的文件加入测试源码集。
        kotlin.srcDir(fileTree("apps") {
            include("**/*Test.kt")
        })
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

