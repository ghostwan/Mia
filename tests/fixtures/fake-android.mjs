// Faux projet Android et faux SDK pour les tests de « Développer avec Mia » : gradlew, adb et sdkmanager en scripts sh, JDK réduit à son
// fichier « release ». gradlew réussit, sauf si le code contient « ERREUR » (compilation) ou « ROUGE » (test).
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

// Image d'un pixel, rendue par une photo de l'écran.
export const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
export const APP = 'fr.exemple.panier';
const put = (file, text, mode = 0o644) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text, { mode }); };
export const LOGCAT = `--------- beginning of main
12-30 10:00:00.000  1000  1200 I ActivityManager: Start proc 4242:${APP}/u0a99 for top-activity {${APP}/.MainActivity}
12-30 10:00:00.100  4242  4242 D Panier  : total calculé, token=abc123secret
12-30 10:00:00.200  7777  7777 I AutreApp: message privé d'une autre application
12-30 10:00:00.300  4242  4242 E AndroidRuntime: FATAL EXCEPTION: main
12-30 10:00:00.300  4242  4242 E AndroidRuntime: Process: ${APP}, PID: 4242
12-30 10:00:00.300  4242  4242 E AndroidRuntime: java.lang.IllegalStateException: panier vide
12-30 10:00:00.300  4242  4242 E AndroidRuntime: \tat ${APP}.PanierViewModel.total(PanierViewModel.kt:12)
`;

/** Écrit le projet dans `app` et le SDK dans `sdk`, avec un JDK 17 dans `jdk`. */
export function fakeAndroid({ app, sdk, jdk }) {
  put(join(app, 'gradle/wrapper/gradle-wrapper.properties'), 'distributionUrl=https\\://services.gradle.org/distributions/gradle-8.11.1-bin.zip\n');
  put(join(app, 'gradle/libs.versions.toml'), '[versions]\nagp = "8.9.0"\ncompileSdk = "36"\n');
  put(join(app, 'local.properties'), `sdk.dir=${sdk}\n`);
  put(join(app, '.gitignore'), 'local.properties\nbuild/\n');
  put(join(app, 'gradlew'), `#!/bin/sh
cd "$(dirname "$0")"
echo "args: $*" >> "${sdk}/appels.log"
echo "java: $JAVA_HOME" >> "${sdk}/appels.log"
echo "> Task :app:preBuild UP-TO-DATE"
case "$*" in *lent*|*Lent*) echo "> Task :app:lent"; sleep 60;; esac
if grep -rq ERREUR app/src; then
  echo "> Task :app:compileDebugKotlin FAILED"
  echo "e: file://$PWD/app/src/Main.kt:3:9 Unresolved reference 'ERREUR'."
  echo
  echo "* What went wrong:"
  echo "Execution failed for task ':app:compileDebugKotlin'."
  echo
  echo "* Try:"
  echo "> Run with --info"
  exit 1
fi
mkdir -p app/build/outputs/apk/debug app/build/test-results/testDebugUnitTest
echo '{"applicationId":"${APP}","variantName":"debug","elements":[]}' > app/build/outputs/apk/debug/output-metadata.json
case "$*" in *test*)
  if grep -rq ROUGE app/src; then
    printf '%s' '<testsuite name="PanierTest" tests="2" failures="1"><testcase name="total avec quantité" classname="${APP}.PanierTest" time="0.1"><failure message="expected:&lt;4&gt; but was:&lt;2&gt;" type="AssertionError">java.lang.AssertionError: x
	at org.junit.Assert.fail(Assert.java:89)
	at ${APP}.PanierTest.total(PanierTest.kt:14)</failure></testcase><testcase name="vide" classname="${APP}.PanierTest" time="0"/></testsuite>' > app/build/test-results/testDebugUnitTest/TEST-Panier.xml
    echo "> Task :app:testDebugUnitTest FAILED"; exit 1
  fi
  printf '%s' '<testsuite tests="2"><testcase name="a" classname="X"/><testcase name="b" classname="X"><skipped/></testcase></testsuite>' > app/build/test-results/testDebugUnitTest/TEST-Panier.xml;;
esac
echo "w: file://$PWD/app/src/Main.kt:1:1 inutilisé"
echo "BUILD SUCCESSFUL"
`, 0o755);
  put(join(jdk, 'release'), 'JAVA_VERSION="17.0.9"\n'); mkdirSync(join(jdk, 'bin'), { recursive: true });
  mkdirSync(join(sdk, 'platforms/android-35'), { recursive: true });
  put(join(sdk, 'logcat.txt'), LOGCAT);
  put(join(sdk, 'platform-tools/adb'), `#!/bin/sh
echo "adb: $*" >> "${sdk}/appels.log"
case "$*" in
  devices*) printf 'List of devices attached\\nABC123\\tdevice product:x model:Pixel_8 device:y\\n';;
  *'pidof screenrecord'*) cat "${sdk}/filme" 2>/dev/null;;
  *'shell screenrecord'*) [ -f "${sdk}/sans-video" ] && { echo "Unable to get output buffers"; exit 1; }; sleep 0.4; echo 5151 > "${sdk}/filme"; while [ -f "${sdk}/filme" ]; do sleep 0.1; done; sleep 1.2; printf 'ftypisom moov images' > "${sdk}/distant";;
  *'kill -2 5151'*) rm -f "${sdk}/filme";;
  *screencap*) printf '%s' '${PIXEL}' | base64 -d > "${sdk}/distant";;
  *' pull '*) for f in "$@"; do :; done; cp "${sdk}/distant" "$f";;
  *pidof*) [ -f "${sdk}/vivante" ] && echo 4242;;
  *monkey*) echo "Events injected: 1";;
  *'logcat -v'*) grep -v FATAL "${sdk}/logcat.txt" | head -4; while :; do [ -f "${sdk}/plante" ] && { cat "${sdk}/logcat.txt"; rm "${sdk}/plante"; }; sleep 0.2; done;;
  *logcat*) cat "${sdk}/logcat.txt";;
esac
exit 0
`, 0o755);
  put(join(sdk, 'cmdline-tools/latest/bin/sdkmanager'), `#!/bin/sh
echo "sdkmanager: $*" >> "${sdk}/appels.log"
read ok; [ "$ok" = y ] || exit 1
mkdir -p "${sdk}/platforms/android-36"; echo "[====] 100% Unzipping"
`, 0o755);
}
