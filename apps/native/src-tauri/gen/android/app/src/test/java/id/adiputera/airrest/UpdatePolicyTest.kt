package id.adiputera.airrest

import org.junit.Assert.*
import org.junit.Test

class UpdatePolicyTest {
    private fun asset(arch: String = "arm64") = UpdateAsset(
        "airrest-1.3.4-android-$arch.apk",
        "https://github.com/adiputera/AirREST/releases/download/v1.3.4/airrest-1.3.4-android-$arch.apk",
        1024, null,
    )

    @Test fun selectsApkUsingNativeAbiOrder() {
        val assets = listOf(asset(), asset("x86_64"))
        assertEquals(asset(), UpdatePolicy.selectAsset(assets, "v1.3.4", listOf("arm64-v8a", "armeabi-v7a")))
        assertEquals(asset("x86_64"), UpdatePolicy.selectAsset(assets, "v1.3.4", listOf("x86_64", "x86")))
    }

    @Test fun returnsNullOrThrowsWhenNoApkMatchesDeviceAbi() {
        assertNull(UpdatePolicy.selectAssetOrNull(listOf(asset()), "v1.3.4", listOf("x86_64")))
        assertNull(UpdatePolicy.selectAssetOrNull(listOf(asset()), "v1.3.4", listOf("armeabi-v7a")))
        assertThrows(IllegalArgumentException::class.java) {
            UpdatePolicy.selectAsset(listOf(asset()), "v1.3.4", listOf("x86_64"))
        }
        assertThrows(IllegalArgumentException::class.java) {
            UpdatePolicy.selectAsset(listOf(asset()), "v1.3.4", listOf("armeabi-v7a"))
        }
    }

    @Test fun rejectsUntrustedUrlsAndInvalidMetadata() {
        val good = asset()
        val invalid = listOf(
            good.copy(url = good.url.replace("https:", "http:")),
            good.copy(url = good.url.replace("github.com", "github.com.example.com")),
            good.copy(url = good.url.replace("adiputera/AirREST", "example/other")),
            good.copy(url = good.url.replace("/v1.3.4/", "/v1.3.3/")),
            good.copy(url = good.url + "?redirect=example.com"),
            good.copy(url = good.url.replace("github.com", "user@github.com")),
            good.copy(size = 0), good.copy(digest = "sha256:bad"),
        )
        invalid.forEach { value ->
            assertThrows(IllegalArgumentException::class.java) {
                UpdatePolicy.selectAsset(listOf(value), "v1.3.4", listOf("arm64-v8a"))
            }
        }
    }

    @Test fun validatesOfficialReleasePageUrlsOnly() {
        val validUrl = "https://github.com/adiputera/AirREST/releases/tag/v1.3.4"
        assertEquals(validUrl, UpdatePolicy.validateReleaseUrl(validUrl, "v1.3.4"))
        val invalid = listOf(
            validUrl.replace("https:", "http:"),
            validUrl.replace("github.com", "github.com.example.com"),
            validUrl.replace("adiputera/AirREST", "example/other"),
            validUrl.replace("/v1.3.4", "/v1.3.3"),
            "$validUrl?tab=assets",
            "$validUrl#readme",
            validUrl.replace("github.com", "user@github.com"),
            "https://github.com/adiputera/AirREST/releases/download/v1.3.4/airrest-1.3.4-android-arm64.apk",
        )
        invalid.forEach { value ->
            assertThrows(IllegalArgumentException::class.java) {
                UpdatePolicy.validateReleaseUrl(value, "v1.3.4")
            }
        }
    }

    @Test fun versionsFollowReleaseVersionCodeAndRejectPreReleases() {
        assertEquals("1.3.4", UpdatePolicy.version("android-v1.3.4"))
        assertEquals(1003004L, UpdatePolicy.versionCode("1.3.4"))
        listOf("v1.3.4-beta", "../1.3.4", "1.3", "1.1000.0").forEach {
            assertThrows(IllegalArgumentException::class.java) { UpdatePolicy.version(it) }
        }
    }

    @Test fun validatesSelfHostedAllowlistModeAndRejectsUnsafeUrls() {
        val releaseOrigins = UpdatePolicy.parseAllowedOrigins("https://hub.example.com:443")
        val downloadOrigins = UpdatePolicy.parseAllowedOrigins("https://storage.example.com")
        assertEquals(setOf("https://hub.example.com"), releaseOrigins)
        assertEquals(setOf("https://storage.example.com"), downloadOrigins)

        val validReleaseUrl = "https://hub.example.com/?release=v1.8.0"
        assertEquals(validReleaseUrl, UpdatePolicy.validateReleaseUrl(validReleaseUrl, "v1.8.0", releaseOrigins))

        val arm64Asset = UpdateAsset(
            "airrest-1.8.0-android-arm64.apk",
            "https://storage.example.com/releases/v1.8.0/airrest-1.8.0-android-arm64.apk?sv=2024&sig=abc",
            2048,
            "sha256:" + "a".repeat(64),
        )
        val armv7Asset = UpdateAsset(
            "airrest-1.8.0-android-armeabi-v7a.apk",
            "https://storage.example.com/releases/v1.8.0/airrest-1.8.0-android-armeabi-v7a.apk",
            1024,
            null,
        )
        assertEquals(
            arm64Asset,
            UpdatePolicy.selectAsset(listOf(armv7Asset, arm64Asset), "v1.8.0", listOf("arm64-v8a"), downloadOrigins),
        )
        assertEquals(
            armv7Asset,
            UpdatePolicy.selectAsset(listOf(armv7Asset, arm64Asset), "v1.8.0", listOf("armeabi-v7a"), downloadOrigins),
        )

        listOf(
            "http://hub.example.com/?release=v1.8.0",
            "https://evil.example.com/?release=v1.8.0",
            "https://user@hub.example.com/?release=v1.8.0",
            "https://hub.example.com/?release=v1.8.0#frag",
        ).forEach { badRelease ->
            assertThrows(IllegalArgumentException::class.java) {
                UpdatePolicy.validateReleaseUrl(badRelease, "v1.8.0", releaseOrigins)
            }
        }

        listOf(
            arm64Asset.copy(url = "http://storage.example.com/releases/v1.8.0/airrest-1.8.0-android-arm64.apk"),
            arm64Asset.copy(url = "https://evil.example.com/releases/v1.8.0/airrest-1.8.0-android-arm64.apk"),
            arm64Asset.copy(url = "https://user@storage.example.com/releases/v1.8.0/airrest-1.8.0-android-arm64.apk"),
            arm64Asset.copy(url = "https://storage.example.com/releases/v1.8.0/airrest-1.8.0-android-arm64.apk#frag"),
            arm64Asset.copy(url = "https://storage.example.com/releases/../v1.8.0/airrest-1.8.0-android-arm64.apk"),
        ).forEach { badAsset ->
            assertThrows(IllegalArgumentException::class.java) {
                UpdatePolicy.selectAsset(listOf(badAsset), "v1.8.0", listOf("arm64-v8a"), downloadOrigins)
            }
        }
    }

    @Test fun selectsSelfHostedCustomApkByPlatformWhileKeepingGitHubStrict() {
        val downloadOrigins = UpdatePolicy.parseAllowedOrigins("https://storage.example.com")
        val customArm64 = UpdateAsset(
            "custom-client-1.8.0-arm64.apk",
            "https://storage.example.com/releases/v1.8.0/custom-client-1.8.0-arm64.apk",
            2048,
            null,
            platform = "android-arm64",
        )
        val unsafeName = customArm64.copy(
            name = "../evil.apk",
            url = "https://storage.example.com/releases/v1.8.0/../evil.apk",
        )
        val nonApk = customArm64.copy(
            name = "custom-client-1.8.0-arm64.aab",
            url = "https://storage.example.com/releases/v1.8.0/custom-client-1.8.0-arm64.aab",
        )

        assertEquals(
            customArm64,
            UpdatePolicy.selectAsset(
                listOf(unsafeName, nonApk, customArm64),
                "v1.8.0",
                listOf("arm64-v8a"),
                downloadOrigins,
            ),
        )
        assertNull(
            UpdatePolicy.selectAssetOrNull(
                listOf(customArm64),
                "v1.8.0",
                listOf("x86_64"),
                downloadOrigins,
            ),
        )
        assertNull(
            UpdatePolicy.selectAssetOrNull(
                listOf(customArm64),
                "v1.8.0",
                listOf("arm64-v8a"),
            ),
        )
    }
}
