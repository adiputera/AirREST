package id.adiputera.airrest

import java.net.URI

internal data class UpdateAsset(
    val name: String,
    val url: String,
    val size: Long,
    val digest: String?,
    val platform: String? = null,
)

/** Release validation and ABI selection rules without Android I/O, also used by JVM tests. */
internal object UpdatePolicy {
    private const val OFFICIAL_REPO_PREFIX = "/adiputera/AirREST/releases"

    fun parseAllowedOrigins(raw: String?): Set<String> {
        if (raw.isNullOrBlank()) return emptySet()
        return raw.split(',')
            .mapNotNull { entry ->
                val trimmed = entry.trim()
                if (trimmed.isEmpty()) return@mapNotNull null
                val uri = runCatching { URI(trimmed) }.getOrNull() ?: return@mapNotNull null
                if (uri.scheme != "https" || uri.host.isNullOrBlank() || uri.userInfo != null || uri.fragment != null) {
                    return@mapNotNull null
                }
                normalizeOrigin(uri)
            }
            .toSet()
    }

    private fun normalizeOrigin(uri: URI): String {
        val host = uri.host.lowercase()
        val portSuffix = if (uri.port != -1 && uri.port != 443) ":${uri.port}" else ""
        return "https://$host$portSuffix"
    }

    fun version(value: String): String {
        val normalized = value.replace(Regex("^(android-|desktop-)?v?"), "")
        require(Regex("[0-9]+\\.[0-9]+\\.[0-9]+").matches(normalized)) {
            "Only stable release versions can be installed."
        }
        versionCode(normalized)
        return normalized
    }

    fun versionCode(version: String): Long {
        val parts = version.split('.').map { it.toLong() }
        require(parts.size == 3 && parts[0] in 0..2099 && parts[1] in 0..999 && parts[2] in 0..999) {
            "Invalid update version."
        }
        return parts[0] * 1_000_000 + parts[1] * 1_000 + parts[2]
    }

    private fun validateGitHubUri(url: String, expectedPath: String, errorMessage: String): String {
        val uri = URI(url)
        require(
            uri.scheme == "https" &&
                uri.host == "github.com" &&
                uri.port == -1 &&
                uri.userInfo == null &&
                uri.query == null &&
                uri.fragment == null &&
                uri.rawPath == expectedPath
        ) {
            errorMessage
        }
        return url
    }

    private fun validateAllowlistedHttpsUri(
        url: String,
        allowedOrigins: Set<String>,
        errorMessage: String,
    ): URI {
        val uri = URI(url)
        require(
            uri.scheme == "https" &&
                !uri.host.isNullOrBlank() &&
                uri.userInfo == null &&
                uri.fragment == null &&
                normalizeOrigin(uri) in allowedOrigins
        ) {
            errorMessage
        }
        return uri
    }

    fun validateReleaseUrl(
        url: String,
        release: String,
        allowedReleaseOrigins: Set<String> = emptySet(),
    ): String {
        version(release)
        if (allowedReleaseOrigins.isEmpty()) {
            return validateGitHubUri(
                url,
                "$OFFICIAL_REPO_PREFIX/tag/$release",
                "The release page must come from the official AirREST repository.",
            )
        }
        validateAllowlistedHttpsUri(
            url,
            allowedReleaseOrigins,
            "The release page must come from an allowed release origin.",
        )
        return url
    }

    /**
     * Checks that an APK file name ends with `.apk` and contains no path separators or traversal segments.
     */
    internal fun isSafeApkFileName(name: String): Boolean =
        name.length > 4 &&
            name.endsWith(".apk", ignoreCase = true) &&
            !name.contains('/') &&
            !name.contains('\\') &&
            !name.contains("..")

    fun selectAssetOrNull(
        assets: List<UpdateAsset>,
        release: String,
        abis: List<String>,
        allowedDownloadOrigins: Set<String> = emptySet(),
    ): UpdateAsset? {
        val version = version(release)
        val architectures = abis.mapNotNull {
            when (it) {
                "arm64-v8a" -> "arm64"
                "armeabi-v7a" -> "armeabi-v7a"
                "x86_64" -> "x86_64"
                else -> null
            }
        }
        val asset = architectures.firstNotNullOfOrNull { arch ->
            if (allowedDownloadOrigins.isNotEmpty()) {
                val expectedPlatform = "android-$arch"
                assets.find {
                    it.platform?.equals(expectedPlatform, ignoreCase = true) == true &&
                        isSafeApkFileName(it.name)
                } ?: assets.find { it.name == "airrest-$version-android-$arch.apk" }
            } else {
                assets.find { it.name == "airrest-$version-android-$arch.apk" }
            }
        } ?: return null
        if (allowedDownloadOrigins.isEmpty()) {
            validateGitHubUri(
                asset.url,
                "$OFFICIAL_REPO_PREFIX/download/$release/${asset.name}",
                "The APK must come from the official AirREST release.",
            )
        } else {
            val uri = validateAllowlistedHttpsUri(
                asset.url,
                allowedDownloadOrigins,
                "The APK must come from an allowed download origin.",
            )
            val path = uri.rawPath ?: ""
            require(
                isSafeApkFileName(asset.name) &&
                    !path.split('/').contains("..") &&
                    path.endsWith("/${asset.name}")
            ) {
                "The APK URL path is invalid."
            }
        }
        require(asset.size > 0) { "The release does not contain a valid APK size." }
        require(asset.digest == null || Regex("sha256:[a-fA-F0-9]{64}").matches(asset.digest)) {
            "The release contains an invalid APK checksum."
        }
        return asset
    }

    fun selectAsset(
        assets: List<UpdateAsset>,
        release: String,
        abis: List<String>,
        allowedDownloadOrigins: Set<String> = emptySet(),
    ): UpdateAsset =
        selectAssetOrNull(assets, release, abis, allowedDownloadOrigins)
            ?: throw IllegalArgumentException("No APK is available for this device's architecture.")
}
