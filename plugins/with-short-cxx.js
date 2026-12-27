const { withProjectBuildGradle } = require('expo/config-plugins');

/**
 * Lets scripts/android-build.ps1 put C++ intermediates on a short path, because
 * Windows cannot create paths longer than 260 characters. Does nothing unless
 * HOMESTOCK_CXX_DIR is set, so EAS, macOS and Linux builds are unaffected.
 */
module.exports = (config) =>
  withProjectBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes('HOMESTOCK_CXX_DIR')) {
      // Must come before the Expo root plugin, which already configures the subprojects.
      c.modResults.contents = c.modResults.contents.replace(/^apply plugin:/m, `def shortCxxDir = System.getenv('HOMESTOCK_CXX_DIR')
if (shortCxxDir) {
  subprojects { p ->
    ['com.android.library', 'com.android.application'].each { id ->
      p.plugins.withId(id) {
        p.android.externalNativeBuild.cmake.buildStagingDirectory = new File(shortCxxDir, Integer.toHexString(p.path.hashCode()))
        // Lets CMake shorten long object names again. Build tools raise this limit, which ninja then rejects.
        p.android.defaultConfig.externalNativeBuild.cmake.arguments('-DCMAKE_OBJECT_PATH_MAX=240')
      }
    }
  }
}

apply plugin:`);
    }
    return c;
  });
