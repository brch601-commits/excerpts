package com.excerpts.timernotification

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewGroup
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * Shown by [CrashGuard] after an uncaught exception. Runs in its own process
 * (`:crash`), built from framework widgets only, so it opens even when the
 * app's own code cannot. Copy / Share the report, then reopen the app.
 */
class CrashActivity : Activity() {
  companion object {
    const val EXTRA_REPORT = "report"
    private const val BACKGROUND = 0xFFF3F2F7.toInt()
    private const val CARD = 0xFFFFFFFF.toInt()
    private const val INK = 0xFF17151F.toInt()
    private const val INK_SOFT = 0xFF6F6C80.toInt()
    private const val BRAND = 0xFF5436E8.toInt()
    private const val BRAND_TINT = 0xFFE7E2FB.toInt()
  }

  private var report: String = ""

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    report = intent?.getStringExtra(EXTRA_REPORT)
      ?: CrashGuard.readSavedReport(this)
      ?: "No details were recorded."
    val appName = try { applicationInfo.loadLabel(packageManager).toString() } catch (ignored: Throwable) { "Excerpts" }

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(BACKGROUND)
      fitsSystemWindows = true
      setPadding(dp(20), dp(28), dp(20), dp(20))
    }

    root.addView(TextView(this).apply {
      text = "$appName stopped unexpectedly"
      setTextColor(INK)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
      typeface = Typeface.DEFAULT_BOLD
    })
    root.addView(TextView(this).apply {
      text = "Your entries are safe on this phone. Copy or share the details below and send them to the developer, then open the app again."
      setTextColor(INK_SOFT)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      setPadding(0, dp(8), 0, dp(16))
    })

    val card = ScrollView(this).apply {
      background = rounded(CARD, dp(18))
      setPadding(dp(14), dp(14), dp(14), dp(14))
      isVerticalScrollBarEnabled = true
    }
    card.addView(TextView(this).apply {
      text = report
      setTextColor(INK)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
      typeface = Typeface.MONOSPACE
      setTextIsSelectable(true)
      ellipsize = null
      maxLines = Int.MAX_VALUE
    })
    root.addView(card, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

    val row = LinearLayout(this).apply {
      orientation = LinearLayout.HORIZONTAL
      setPadding(0, dp(16), 0, dp(10))
    }
    row.addView(button("Copy details", BRAND_TINT, BRAND) { copy() }, rowParams(dp(10)))
    row.addView(button("Share", BRAND_TINT, BRAND) { share() }, rowParams(0))
    root.addView(row)
    root.addView(button("Open $appName again", BRAND, Color.WHITE) { relaunch() },
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(52)))

    setContentView(root)
  }

  private fun copy() {
    try {
      val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
      clipboard.setPrimaryClip(ClipData.newPlainText("Crash report", report))
      Toast.makeText(this, "Copied — paste it into a message to the developer", Toast.LENGTH_SHORT).show()
    } catch (ignored: Throwable) {
      Toast.makeText(this, "Could not copy; select the text instead", Toast.LENGTH_SHORT).show()
    }
  }

  private fun share() {
    try {
      val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, "Crash report")
        putExtra(Intent.EXTRA_TEXT, report)
      }
      startActivity(Intent.createChooser(send, "Share crash report"))
    } catch (ignored: Throwable) {
      copy()
    }
  }

  private fun relaunch() {
    try {
      val launch = packageManager.getLaunchIntentForPackage(packageName)
      if (launch != null) {
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        startActivity(launch)
      }
    } catch (ignored: Throwable) {
      // fall through: just close
    }
    finish()
    android.os.Process.killProcess(android.os.Process.myPid())
  }

  @Deprecated("Deprecated in Java")
  override fun onBackPressed() {
    finish()
    android.os.Process.killProcess(android.os.Process.myPid())
  }

  private fun button(label: String, fill: Int, textColor: Int, onClick: () -> Unit): Button =
    Button(this).apply {
      text = label
      isAllCaps = false
      setTextColor(textColor)
      setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
      typeface = Typeface.DEFAULT_BOLD
      background = rounded(fill, dp(16))
      gravity = Gravity.CENTER
      stateListAnimator = null
      elevation = 0f
      ellipsize = TextUtils.TruncateAt.END
      maxLines = 1
      setOnClickListener { onClick() }
    }

  private fun rowParams(marginEnd: Int): LinearLayout.LayoutParams =
    LinearLayout.LayoutParams(0, dp(48), 1f).apply { this.marginEnd = marginEnd }

  private fun rounded(color: Int, radius: Int): GradientDrawable = GradientDrawable().apply {
    shape = GradientDrawable.RECTANGLE
    cornerRadius = radius.toFloat()
    setColor(color)
  }

  private fun dp(value: Int): Int =
    (value * resources.displayMetrics.density + 0.5f).toInt()
}
