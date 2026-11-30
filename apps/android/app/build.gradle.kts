import java.util.Properties
import javax.inject.Inject

plugins {
    id("com.android.application")
}

/**
 * Copies the built mobile web app (apps/mobile/dist) into the APK assets under `web/`, so the app can
 * speak without a computer. The copy is generated under build/ and never committed.
 *
 * Build the web app first: `npm run build -w @speed-deck/mobile` from the repository root
 * (`npm run android:debug -w @speed-deck/android` does both).
 */
abstract class BundleWebApp : DefaultTask() {
    @get:InputFiles
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val webDist: ConfigurableFileCollection

    @get:Internal
    abstract val webDistDir: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @get:Inject
    abstract val files: FileSystemOperations

    @TaskAction
    fun copy() {
        val dist = webDistDir.get().asFile
        if (!dist.resolve("index.html").isFile) {
            throw GradleException(
                "The mobile web app is not built: ${dist.path} has no index.html. " +
                    "Run `npm run build -w @speed-deck/mobile` from the repository root first.",
            )
        }
        files.sync {
            from(dist)
            into(outputDirectory.dir("web"))
        }
    }
}

val mobileDist = rootProject.layout.projectDirectory.dir("../mobile/dist")
val bundleWebApp = tasks.register<BundleWebApp>("bundleWebApp") {
    webDistDir.set(mobileDist)
    webDist.from(mobileDist)
}

/**
 * One library the Android app ships, as its POM (or the nearest parent POM that names one) states its licence.
 * Serialised as tab-separated text so the list is a plain task input.
 */
data class ShippedLibrary(val coordinates: String, val licenceName: String?, val licenceUrl: String?) {
    fun serialise() = listOf(coordinates, licenceName.orEmpty(), licenceUrl.orEmpty()).joinToString("\t")

    companion object {
        fun parse(line: String): ShippedLibrary {
            val (coordinates, name, url) = line.split("\t")
            return ShippedLibrary(coordinates, name.ifBlank { null }, url.ifBlank { null })
        }
    }
}

/**
 * Writes `android-notices/THIRD-PARTY-NOTICES-ANDROID.txt` into the APK assets: every library on the release
 * runtime classpath with the licence its POM states, then the full text of each open-source licence found
 * (from `app/licences/`). Terms that are not open-source licences (Google's Android SDK and Play services
 * terms) are named with their URL. The build fails when a library states no licence, or states one that is
 * neither in `app/licences/` nor a known reference-only term, instead of leaving it out. The web app's
 * licences screen shows this file through `DeviceBridge.thirdPartyNotices`.
 */
abstract class AndroidNotices : DefaultTask() {
    @get:Input
    abstract val libraries: ListProperty<String>

    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val licenceTexts: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDirectory: DirectoryProperty

    @TaskAction
    fun write() {
        val shipped = libraries.get().map(ShippedLibrary::parse).sortedBy { it.coordinates }
        val problems = mutableListOf<String>()
        val used = linkedSetOf<KnownLicence>()
        for (library in shipped) {
            if (library.licenceName == null && library.licenceUrl == null) {
                problems += "${library.coordinates} states no licence in its POM or a parent POM"
                continue
            }
            val known = KnownLicence.of(library)
            if (known == null) {
                problems += "${library.coordinates}: unknown licence \"${library.licenceName}\" (${library.licenceUrl}); " +
                    "add its text to app/licences/ and to KnownLicence"
                continue
            }
            used += known
        }
        if (problems.isNotEmpty()) {
            throw GradleException("Android third-party notices cannot be generated:\n" + problems.joinToString("\n") { "  - $it" })
        }

        val rule = "=".repeat(80)
        val text = buildString {
            appendLine("THIRD-PARTY NOTICES (ANDROID APP)")
            appendLine()
            appendLine("The Speed Deck Android app includes the following libraries, with the licence or terms each one states.")
            appendLine("Generated at build time from the release runtime classpath.")
            appendLine()
            for (library in shipped) {
                val known = KnownLicence.of(library)!!
                appendLine(library.coordinates)
                appendLine("Licence: ${library.licenceName ?: known.title}")
                library.licenceUrl?.let { appendLine("URL: $it") }
                appendLine()
            }
            for (licence in used.sortedBy { it.ordinal }) {
                appendLine(rule)
                appendLine(licence.title)
                appendLine(rule)
                appendLine()
                if (licence.textFile != null) {
                    appendLine(licenceTexts.file(licence.textFile).get().asFile.readText().replace("\r\n", "\n").trim())
                } else {
                    appendLine("These are terms of service, not an open-source licence. Read them at:")
                    appendLine(licence.referenceUrl)
                }
                appendLine()
            }
        }
        val out = outputDirectory.dir("android-notices").get().asFile
        out.deleteRecursively()
        out.mkdirs()
        out.resolve("THIRD-PARTY-NOTICES-ANDROID.txt").writeText(text)
    }

    /** The licences and terms the notices know how to present. */
    enum class KnownLicence(val title: String, val textFile: String?, val referenceUrl: String?, val matches: (ShippedLibrary) -> Boolean) {
        APACHE_2(
            "Apache License, Version 2.0",
            "Apache-2.0.txt",
            null,
            { library ->
                val name = library.licenceName.orEmpty().lowercase()
                val url = library.licenceUrl.orEmpty().lowercase()
                (name.contains("apache") && name.contains("2.0")) || name == "apache-2.0" ||
                    url.contains("apache.org/licenses/license-2.0")
            },
        ),
        ANDROID_SDK(
            "Android Software Development Kit License",
            null,
            "https://developer.android.com/studio/terms.html",
            { library ->
                library.licenceName.orEmpty().equals("Android Software Development Kit License", ignoreCase = true) ||
                    library.licenceUrl.orEmpty().contains("developer.android.com/studio/terms")
            },
        ),
        ML_KIT(
            "ML Kit Terms of Service",
            null,
            "https://developers.google.com/ml-kit/terms",
            { library ->
                library.licenceName.orEmpty().equals("ML Kit Terms of Service", ignoreCase = true) ||
                    library.licenceUrl.orEmpty().contains("developers.google.com/ml-kit/terms")
            },
        ),
        ;

        companion object {
            fun of(library: ShippedLibrary): KnownLicence? = entries.firstOrNull { it.matches(library) }
        }
    }
}

/**
 * The release runtime libraries with the licence their POM states. Parent POMs are read when a POM names
 * none. Resolved lazily, when the notices task runs.
 */
val shippedLibraries: Provider<List<String>> = provider {
    fun pomOf(group: String, module: String, version: String): File? =
        dependencies.createArtifactResolutionQuery()
            .forModule(group, module, version)
            .withArtifacts(MavenModule::class.java, MavenPomArtifact::class.java)
            .execute()
            .resolvedComponents
            .flatMap { it.getArtifacts(MavenPomArtifact::class.java) }
            .filterIsInstance<ResolvedArtifactResult>()
            .firstOrNull()
            ?.file

    fun childText(element: org.w3c.dom.Element, tag: String): String? =
        (0 until element.childNodes.length).map { element.childNodes.item(it) }
            .firstOrNull { it is org.w3c.dom.Element && it.tagName == tag }
            ?.textContent?.trim()?.ifEmpty { null }

    fun licenceOf(pom: File?, depth: Int = 0): Pair<String?, String?> {
        if (pom == null || depth > 5) return null to null
        val document = javax.xml.parsers.DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(pom)
        val root = document.documentElement
        val licence = root.getElementsByTagName("license").let { if (it.length > 0) it.item(0) as org.w3c.dom.Element else null }
        if (licence != null) return childText(licence, "name") to childText(licence, "url")
        val parent = root.getElementsByTagName("parent").let { if (it.length > 0) it.item(0) as org.w3c.dom.Element else null }
            ?: return null to null
        val group = childText(parent, "groupId") ?: return null to null
        val artifact = childText(parent, "artifactId") ?: return null to null
        val version = childText(parent, "version") ?: return null to null
        return licenceOf(pomOf(group, artifact, version), depth + 1)
    }

    configurations.getByName("releaseRuntimeClasspath").incoming.resolutionResult.allComponents
        .mapNotNull { it.id as? ModuleComponentIdentifier }
        .map { id ->
            val (name, url) = licenceOf(pomOf(id.group, id.module, id.version))
            ShippedLibrary("${id.group}:${id.module}:${id.version}", name, url).serialise()
        }
        .distinct()
}

val androidNotices = tasks.register<AndroidNotices>("androidNotices") {
    libraries.set(shippedLibraries)
    licenceTexts.set(layout.projectDirectory.dir("licences"))
}

/**
 * The upload key that signs the release bundle for Google Play. Its location and passwords come from
 * `apps/android/keystore.properties` (git-ignored; keys `storeFile`, `storePassword`, `keyAlias`,
 * `keyPassword`) or, for each value missing there, from the environment variables below. With none of
 * them set, release builds are left unsigned; with only some, the build stops and names what is missing.
 */
val keystoreProperties = Properties().apply {
    val file = rootProject.file("keystore.properties")
    if (file.isFile) file.inputStream().use(::load)
}
val uploadSigning: Map<String, String?> = mapOf(
    "storeFile" to "SPEED_DECK_UPLOAD_STORE_FILE",
    "storePassword" to "SPEED_DECK_UPLOAD_STORE_PASSWORD",
    "keyAlias" to "SPEED_DECK_UPLOAD_KEY_ALIAS",
    "keyPassword" to "SPEED_DECK_UPLOAD_KEY_PASSWORD",
).mapValues { (property, variable) ->
    (keystoreProperties.getProperty(property) ?: providers.environmentVariable(variable).orNull)?.trim()?.takeIf(String::isNotEmpty)
}
val missingSigningValues = uploadSigning.filterValues { it == null }.keys
if (missingSigningValues.isNotEmpty() && missingSigningValues.size < uploadSigning.size) {
    throw GradleException(
        "The upload key is only partly configured: $missingSigningValues missing. " +
            "Set every value in apps/android/keystore.properties (see README.md, \"Publishing to Google Play\"), or none.",
    )
}
val hasUploadKey = missingSigningValues.isEmpty()

android {
    namespace = "com.alejoxcode.speeddeck"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.alejoxcode.speeddeck"
        minSdk = 26
        targetSdk = 36
        // Bump both in gradle.properties: Google Play refuses a versionCode it has already seen.
        versionCode = providers.gradleProperty("speedDeck.versionCode").get().toInt()
        versionName = providers.gradleProperty("speedDeck.versionName").get()
    }

    signingConfigs {
        if (hasUploadKey) {
            create("release") {
                storeFile = rootProject.file(uploadSigning.getValue("storeFile")!!)
                storePassword = uploadSigning.getValue("storePassword")
                keyAlias = uploadSigning.getValue("keyAlias")
                keyPassword = uploadSigning.getValue("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            // Not minified: R8 has not been checked on a phone against the JavaScript bridges
            // (@JavascriptInterface methods are called by name from the web app).
            isMinifyEnabled = false
            // Without an upload key the bundle is built unsigned (Google Play will not accept it).
            signingConfig = if (hasUploadKey) signingConfigs.getByName("release") else null
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(bundleWebApp, BundleWebApp::outputDirectory)
        variant.sources.assets?.addGeneratedSourceDirectory(androidNotices, AndroidNotices::outputDirectory)
    }
}

dependencies {
    implementation("androidx.appcompat:appcompat:1.7.1")
    implementation("androidx.activity:activity-ktx:1.10.1")
    implementation("androidx.core:core-ktx:1.16.0")
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
    // Google Play Billing (one-time "remove ads" product), with the Kotlin extensions.
    implementation("com.android.billingclient:billing-ktx:9.1.0")

    testImplementation("junit:junit:4.13.2")
}
