package com.excerpts.timernotification

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Last line of defence against a silent crash. A release build that throws an
 * uncaught exception — in native code, in a module, or a fatal JavaScript
 * error — normally just closes. This handler writes a report to
 * <files>/crash/last-crash.txt and opens [CrashActivity] (in its own process,
 * so it survives the death of the app process) with the details, a Copy
 * button and a Share button. Installed by [CrashGuardProvider] before
 * `Application.onCreate` runs.
 *
 * Framework classes only — nothing here can itself fail to load.
 */
object CrashGuard {
  const val DIR_NAME = "crash"
  const val FILE_NAME = "last-crash.txt"
  private const val JS_LOG_NAME = "last-error.txt"
  private const val MAX_REPORT_CHARS = 60_000
  private const val TAG = "ExcerptsCrashGuard"

  @Volatile private var installed = false
  @Volatile private var handling = false
  private var startedAt = 0L

  fun install(context: Context) {
    if (installed) return
    installed = true
    startedAt = SystemClock.elapsedRealtime()
    val app = context.applicationContext ?: context
    val previous = Thread.getDefaultUncaughtExceptionHandler()
    Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
      if (handling) {
        previous?.uncaughtException(thread, throwable)
        return@setDefaultUncaughtExceptionHandler
      }
      handling = true
      var shown = false
      try {
        val report = buildReport(app, thread, throwable)
        writeReport(app, report)
        shown = showViewer(app, report)
      } catch (t: Throwable) {
        Log.e(TAG, "Could not record the crash", t)
      }
      if (shown) {
        // The viewer lives in another process; end this one without the system dialog.
        android.os.Process.killProcess(android.os.Process.myPid())
        System.exit(10)
      } else if (previous != null) {
        previous.uncaughtException(thread, throwable)
      } else {
        android.os.Process.killProcess(android.os.Process.myPid())
        System.exit(10)
      }
    }
  }

  fun reportFile(context: Context): File = File(File(context.filesDir, DIR_NAME), FILE_NAME)

  fun readSavedReport(context: Context): String? = try {
    val f = reportFile(context)
    if (f.exists()) f.readText() else null
  } catch (ignored: Throwable) {
    null
  }

  private fun buildReport(app: Context, thread: Thread, throwable: Throwable): String {
    val sb = StringBuilder()
    val label = try { app.applicationInfo.loadLabel(app.packageManager).toString() } catch (ignored: Throwable) { app.packageName }
    val version = try {
      val info = app.packageManager.getPackageInfo(app.packageName, 0)
      @Suppress("DEPRECATION")
      val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()
      "${info.versionName} ($code)"
    } catch (ignored: Throwable) { "?" }
    val time = SimpleDateFormat("yyyy-MM-dd HH:mm:ss Z", Locale.US).format(Date())
    sb.append("$label crash report\n")
    sb.append("Time: $time\n")
    sb.append("App: ${app.packageName} $version\n")
    sb.append("Android: ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT}) · ${Build.MANUFACTURER} ${Build.MODEL}\n")
    sb.append("Process: ${currentProcessName(app)} · thread: ${thread.name}\n")
    sb.append("Since app start: ${SystemClock.elapsedRealtime() - startedAt} ms\n\n")
    sb.append(Log.getStackTraceString(throwable))
    val js = try {
      val f = File(app.filesDir, JS_LOG_NAME)
      if (f.exists()) f.readText() else ""
    } catch (ignored: Throwable) { "" }
    if (js.isNotBlank()) {
      sb.append("\n\n--- Earlier JavaScript errors (last-error.txt) ---\n")
      sb.append(js.takeLast(6_000))
    }
    return sb.toString()
  }

  private fun writeReport(app: Context, report: String) {
    val file = reportFile(app)
    file.parentFile?.mkdirs()
    file.writeText(report.take(MAX_REPORT_CHARS))
  }

  private fun showViewer(app: Context, report: String): Boolean {
    val intent = Intent(app, CrashActivity::class.java)
    intent.addFlags(
      Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_CLEAR_TASK or
        Intent.FLAG_ACTIVITY_CLEAR_TOP or
        Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS
    )
    intent.putExtra(CrashActivity.EXTRA_REPORT, report.take(MAX_REPORT_CHARS))
    app.startActivity(intent)
    return true
  }

  private fun currentProcessName(app: Context): String = try {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      android.app.Application.getProcessName()
    } else {
      val pid = android.os.Process.myPid()
      val manager = app.getSystemService(Context.ACTIVITY_SERVICE) as android.app.ActivityManager
      manager.runningAppProcesses?.firstOrNull { it.pid == pid }?.processName ?: "?"
    }
  } catch (ignored: Throwable) { "?" }
}
