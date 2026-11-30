package com.excerpts.timernotification

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri

/**
 * Content providers are created before `Application.onCreate`, which makes
 * this the earliest place to install the crash handler without touching the
 * generated MainApplication. It serves no data.
 */
class CrashGuardProvider : ContentProvider() {
  override fun onCreate(): Boolean {
    try {
      context?.let { CrashGuard.install(it) }
    } catch (ignored: Throwable) {
      // Never let diagnostics break the launch.
    }
    return true
  }

  override fun query(uri: Uri, projection: Array<String>?, selection: String?, selectionArgs: Array<String>?, sortOrder: String?): Cursor? = null
  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<String>?): Int = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<String>?): Int = 0
}
