package id.tokohakim.pos;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new PrintBridge(), "AndroidPrint");
            webView.addJavascriptInterface(new ShareBridge(), "AndroidShare");
            pasangInsetKeyboard(webView);
        }
    }

    /**
     * Android 15+ (edge-to-edge) tidak lagi menyusutkan WebView saat keyboard muncul. Tanpa ini
     * `visualViewport` di JS tetap setinggi layar, `--vv-height` tidak berubah, dan kolom di
     * bagian bawah (mis. "Ulangi password") tertutup keyboard tanpa bisa digulir. Teruskan inset
     * IME sebagai margin bawah agar WebView menyusut di atas keyboard; versi lama tetap memakai
     * perilaku `adjustResize` bawaan.
     */
    private void pasangInsetKeyboard(WebView webView) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            return;
        }
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            ViewGroup.MarginLayoutParams mlp = (ViewGroup.MarginLayoutParams) v.getLayoutParams();
            mlp.leftMargin = bars.left;
            mlp.rightMargin = bars.right;
            mlp.topMargin = bars.top;
            mlp.bottomMargin = Math.max(bars.bottom, ime.bottom);
            v.setLayoutParams(mlp);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            super.onBackPressed();
            return;
        }
        webView.evaluateJavascript(
                "(window.__tanganiKembaliAndroid ? String(window.__tanganiKembaliAndroid()) : 'false')",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String nilai) {
                        if ("\"true\"".equals(nilai) || "true".equals(nilai)) {
                            // JS sudah menangani (kembali ke beranda / tutup drawer / modal).
                            return;
                        }
                        if (isFinishing() || isDestroyed()) {
                            return;
                        }
                        if (nilai == null || "null".equals(nilai)) {
                            // WebView belum siap / error: pakai perilaku bawaan.
                            kembaliBawaan();
                        } else {
                            finish();
                        }
                    }
                });
    }

    private void kembaliBawaan() {
        MainActivity.super.onBackPressed();
    }

    private final class PrintBridge {
        @JavascriptInterface
        public void cetak() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    cetakSekarang();
                }
            });
        }
    }

    private void cetakSekarang() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            return;
        }
        PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (printManager == null) {
            return;
        }
        String jobName = "Toko Hakim";
        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
        PrintAttributes attributes = new PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                .build();
        try {
            printManager.print(jobName, adapter, attributes);
        } catch (RuntimeException ex) {
            // Activity sedang selesai / print service tidak siap: jangan buat aplikasi crash.
        }
    }

    private final class ShareBridge {

        @JavascriptInterface
        public String simpanBerkas(String base64, String namaFile, String mime) {
            if (base64 == null || base64.isEmpty()) {
                tampilkanToast("Gagal menyimpan berkas");
                return "";
            }
            byte[] data;
            try {
                data = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException ex) {
                tampilkanToast("Gagal menyimpan berkas: data tidak valid");
                return "";
            }
            final String nama = sanitasiNama(namaFile, "berkas");
            String tipe = mime == null ? "" : mime.trim();
            if (tipe.isEmpty()) {
                tipe = "application/octet-stream";
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                return simpanKeDownloadsMediaStore(data, nama, tipe);
            }
            return simpanKePenyimpananAplikasi(data, nama);
        }

        @JavascriptInterface
        public void bagikanTeks(final String teks, final String judul) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    Intent kirim = new Intent(Intent.ACTION_SEND);
                    kirim.setType("text/plain");
                    kirim.putExtra(Intent.EXTRA_TEXT, teks == null ? "" : teks);
                    String judulChooser = (judul == null || judul.trim().isEmpty()) ? "Bagikan" : judul;
                    Intent chooser = Intent.createChooser(kirim, judulChooser);
                    try {
                        startActivity(chooser);
                    } catch (ActivityNotFoundException ex) {
                        Toast.makeText(MainActivity.this, "Tidak ada aplikasi untuk berbagi", Toast.LENGTH_SHORT).show();
                    }
                }
            });
        }

        @JavascriptInterface
        public void bagikanGambar(String base64Png, String namaFile, String judul) {
            bagikanBerkasInternal(base64Png, namaFile, "image/png", judul);
        }

        @JavascriptInterface
        public void bagikanBerkas(String base64, String namaFile, String mime, String judul) {
            String tipe = mime == null ? "" : mime.trim();
            if (tipe.isEmpty()) {
                tipe = "application/octet-stream";
            }
            bagikanBerkasInternal(base64, namaFile, tipe, judul);
        }

        @JavascriptInterface
        public void keluarAplikasi() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    finishAndRemoveTask();
                }
            });
        }
    }

    private void simpanToastUi(final String pesan) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (!isFinishing() && !isDestroyed()) {
                    Toast.makeText(MainActivity.this, pesan, Toast.LENGTH_LONG).show();
                }
            }
        });
    }

    private void tampilkanToast(String pesan) {
        simpanToastUi(pesan);
    }

    private String simpanKeDownloadsMediaStore(byte[] data, String nama, String tipe) {
        ContentResolver resolver = getContentResolver();
        Uri uri = null;
        try {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, nama);
            values.put(MediaStore.Downloads.MIME_TYPE, tipe);
            values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/");
            values.put(MediaStore.Downloads.IS_PENDING, 1);
            uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) {
                tampilkanToast("Gagal menyimpan berkas");
                return "";
            }
            try (OutputStream out = resolver.openOutputStream(uri)) {
                if (out == null) {
                    throw new IOException("Aliran keluaran tidak tersedia");
                }
                out.write(data);
            }
            ContentValues selesai = new ContentValues();
            selesai.put(MediaStore.Downloads.IS_PENDING, 0);
            resolver.update(uri, selesai, null, null);
            tampilkanToast("Disimpan ke Download/" + nama);
            return uri.toString();
        } catch (IOException | RuntimeException ex) {
            if (uri != null) {
                try {
                    resolver.delete(uri, null, null);
                } catch (RuntimeException diabaikan) {
                    // Abaikan kegagalan pembersihan.
                }
            }
            tampilkanToast("Gagal menyimpan berkas");
            return "";
        }
    }

    private String simpanKePenyimpananAplikasi(byte[] data, String nama) {
        try {
            File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dir == null) {
                dir = new File(getFilesDir(), "Download");
            }
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IOException("Folder tidak bisa dibuat");
            }
            File file = new File(dir, nama);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(data);
            }
            tampilkanToast("Disimpan ke " + file.getAbsolutePath());
            return file.getAbsolutePath();
        } catch (IOException | RuntimeException ex) {
            tampilkanToast("Gagal menyimpan berkas");
            return "";
        }
    }

    private void bagikanBerkasInternal(String base64, String namaFile, final String mime, final String judul) {
        final String nama = sanitasiNama(namaFile, "image/png".equals(mime) ? "gambar.png" : "berkas");
        if (base64 == null || base64.isEmpty()) {
            tampilkanToast("Gagal membagikan berkas");
            return;
        }
        byte[] data;
        try {
            data = Base64.decode(base64, Base64.DEFAULT);
        } catch (IllegalArgumentException ex) {
            tampilkanToast("Gagal membagikan berkas: data tidak valid");
            return;
        }
        final File file;
        try {
            File dir = new File(getCacheDir(), "bagikan");
            if (!dir.exists() && !dir.mkdirs()) {
                throw new IOException("Folder cache tidak bisa dibuat");
            }
            file = new File(dir, nama);
            try (FileOutputStream out = new FileOutputStream(file)) {
                out.write(data);
            }
        } catch (IOException | RuntimeException ex) {
            tampilkanToast("Gagal membagikan berkas");
            return;
        }
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                try {
                    Uri uri = FileProvider.getUriForFile(
                            MainActivity.this,
                            getPackageName() + ".fileprovider",
                            file);
                    Intent kirim = new Intent(Intent.ACTION_SEND);
                    kirim.setType(mime);
                    kirim.putExtra(Intent.EXTRA_STREAM, uri);
                    kirim.setClipData(ClipData.newRawUri(file.getName(), uri));
                    kirim.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    String judulChooser = (judul == null || judul.trim().isEmpty()) ? "Bagikan" : judul;
                    Intent chooser = Intent.createChooser(kirim, judulChooser);
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    startActivity(chooser);
                } catch (ActivityNotFoundException | IllegalArgumentException ex) {
                    Toast.makeText(MainActivity.this, "Tidak ada aplikasi untuk berbagi", Toast.LENGTH_SHORT).show();
                }
            }
        });
    }

    private String sanitasiNama(String nama, String bawaan) {
        if (nama == null) {
            return bawaan;
        }
        String bersih = nama.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (bersih.isEmpty() || ".".equals(bersih) || "..".equals(bersih)) {
            return bawaan;
        }
        if (bersih.length() > 120) {
            bersih = bersih.substring(0, 120);
        }
        return bersih;
    }
}
