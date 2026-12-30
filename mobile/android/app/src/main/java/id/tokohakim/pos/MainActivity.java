package id.tokohakim.pos;

import android.Manifest;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothSocket;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.DhcpInfo;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.app.ActivityCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new PrintBridge(), "AndroidPrint");
            webView.addJavascriptInterface(new ShareBridge(), "AndroidShare");
            webView.addJavascriptInterface(new EscPosBridge(), "AndroidEscPos");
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
            selesaiCetak();
            return;
        }
        PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
        if (printManager == null) {
            selesaiCetak();
            return;
        }
        String jobName = "Toko Hakim";
        PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
        PrintAttributes attributes = new PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                .build();
        try {
            PrintJob job = printManager.print(jobName, adapter, attributes);
            tungguCetakSelesai(job);
        } catch (RuntimeException ex) {
            // Activity sedang selesai / print service tidak siap: jangan buat aplikasi crash.
            selesaiCetak();
        }
    }

    /** Pantau pekerjaan cetak; panggil JS setelah selesai/dibatalkan agar struk bisa kembali ke kasir. */
    private void tungguCetakSelesai(final PrintJob job) {
        if (job == null) {
            selesaiCetak();
            return;
        }
        final Handler handler = new Handler(Looper.getMainLooper());
        final long batas = System.currentTimeMillis() + 5 * 60 * 1000L;
        handler.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (job.isCompleted() || job.isCancelled() || job.isFailed() || System.currentTimeMillis() > batas) {
                    selesaiCetak();
                    return;
                }
                handler.postDelayed(this, 400);
            }
        }, 400);
    }

    private void selesaiCetak() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) {
            return;
        }
        webView.evaluateJavascript(
                "window.__setelahCetakSelesai && window.__setelahCetakSelesai()",
                null);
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

    /**
     * Cetak langsung ESC/POS ke printer thermal 58mm lewat Bluetooth SPP atau WiFi (TCP 9100).
     * Semua method mengembalikan JSON; I/O socket dijalankan di thread latar dengan
     * CountDownLatch agar hasil tetap sinkron ke JavaScript.
     */
    private final class EscPosBridge {

        private static final int KODE_IZIN_BT = 1001;
        private static final String UUID_SPP = "00001101-0000-1000-8000-00805F9B34FB";
        private static final int BATAS_WAKTU_DETIK = 12;

        @JavascriptInterface
        public String status() {
            try {
                BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("bluetooth", adapter != null ? 1 : 0);
                out.put("wifi", 1);
                out.put("sdk", Build.VERSION.SDK_INT);
                return out.toString();
            } catch (Exception ex) {
                return "{\"ok\":false,\"error\":\"Gagal membaca status perangkat.\"}";
            }
        }

        @JavascriptInterface
        public String mintaIzinBluetooth() {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                return "{\"ok\":true}";
            }
            final String[] perlu = { Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_SCAN };
            final List<String> belum = new ArrayList<>();
            for (String izin : perlu) {
                if (ActivityCompat.checkSelfPermission(MainActivity.this, izin) != PackageManager.PERMISSION_GRANTED) {
                    belum.add(izin);
                }
            }
            if (belum.isEmpty()) {
                return "{\"ok\":true}";
            }
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!isFinishing() && !isDestroyed()) {
                        ActivityCompat.requestPermissions(MainActivity.this, belum.toArray(new String[0]), KODE_IZIN_BT);
                    }
                }
            });
            return "{\"ok\":false,\"error\":\"Izinkan akses perangkat di dekatnya, lalu ketuk Pindai lagi.\"}";
        }

        @JavascriptInterface
        public String daftarBluetooth() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && ActivityCompat.checkSelfPermission(MainActivity.this, Manifest.permission.BLUETOOTH_CONNECT)
                        != PackageManager.PERMISSION_GRANTED) {
                return "{\"ok\":false,\"error\":\"Izin Bluetooth belum diberikan. Ketuk \\\"Izinkan\\\" lalu pindai lagi.\"}";
            }
            BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
            if (adapter == null) {
                return "{\"ok\":false,\"error\":\"Bluetooth tidak tersedia di perangkat ini.\"}";
            }
            try {
                Set<BluetoothDevice> set = adapter.getBondedDevices();
                JSONArray arr = new JSONArray();
                List<BluetoothDevice> perangkat = new ArrayList<>(set);
                Collections.sort(perangkat, new Comparator<BluetoothDevice>() {
                    @Override
                    public int compare(BluetoothDevice a, BluetoothDevice b) {
                        String na = nama(a);
                        String nb = nama(b);
                        return na.compareToIgnoreCase(nb);
                    }
                });
                for (BluetoothDevice d : perangkat) {
                    JSONObject o = new JSONObject();
                    o.put("nama", nama(d));
                    o.put("alamat", d.getAddress());
                    arr.put(o);
                }
                JSONObject out = new JSONObject();
                out.put("ok", true);
                out.put("perangkat", arr);
                return out.toString();
            } catch (Exception ex) {
                return "{\"ok\":false,\"error\":\"Gagal memindai perangkat Bluetooth.\"}";
            }
        }

        private String nama(BluetoothDevice d) {
            String n = d.getName();
            return (n == null || n.trim().isEmpty()) ? "Perangkat tanpa nama" : n;
        }

        @JavascriptInterface
        public String cetakBluetooth(String alamat, String base64) {
            if (alamat == null || alamat.trim().isEmpty() || base64 == null || base64.isEmpty()) {
                return "{\"ok\":false,\"error\":\"Alamat printer atau data kosong.\"}";
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    && ActivityCompat.checkSelfPermission(MainActivity.this, Manifest.permission.BLUETOOTH_CONNECT)
                        != PackageManager.PERMISSION_GRANTED) {
                return "{\"ok\":false,\"error\":\"Izin Bluetooth belum diberikan.\"}";
            }
            final byte[] data;
            try {
                data = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException ex) {
                return "{\"ok\":false,\"error\":\"Data cetak tidak valid.\"}";
            }
            final String alamatBersih = alamat.trim();
            final CountDownLatch selesai = new CountDownLatch(1);
            final String[] hasil = new String[1];
            new Thread(new Runnable() {
                @Override
                public void run() {
                    BluetoothSocket socket = null;
                    try {
                        BluetoothAdapter adapter = BluetoothAdapter.getDefaultAdapter();
                        if (adapter == null) {
                            hasil[0] = "{\"ok\":false,\"error\":\"Bluetooth tidak tersedia di perangkat ini.\"}";
                            return;
                        }
                        BluetoothDevice device = adapter.getRemoteDevice(alamatBersih);
                        socket = device.createRfcommSocketToServiceRecord(UUID.fromString(UUID_SPP));
                        socket.connect();
                        OutputStream out = socket.getOutputStream();
                        out.write(data);
                        out.flush();
                        hasil[0] = "{\"ok\":true}";
                    } catch (IOException ex) {
                        hasil[0] = "{\"ok\":false,\"error\":\"Gagal menyambung ke printer: " + pesanSingkat(ex) + ".\"}";
                    } catch (Exception ex) {
                        hasil[0] = "{\"ok\":false,\"error\":\"Gagal mengirim data ke printer.\"}";
                    } finally {
                        if (socket != null) {
                            try {
                                socket.close();
                            } catch (IOException diabaikan) {
                                // Abaikan.
                            }
                        }
                        selesai.countDown();
                    }
                }
            }).start();
            return tunggu(selesai, hasil);
        }

        @JavascriptInterface
        public String cetakWifi(String host, int port, String base64) {
            if (host == null || host.trim().isEmpty() || base64 == null || base64.isEmpty()) {
                return "{\"ok\":false,\"error\":\"Alamat printer atau data kosong.\"}";
            }
            final String hostBersih = host.trim();
            final int portEfektif = port > 0 ? port : 9100;
            final byte[] data;
            try {
                data = Base64.decode(base64, Base64.DEFAULT);
            } catch (IllegalArgumentException ex) {
                return "{\"ok\":false,\"error\":\"Data cetak tidak valid.\"}";
            }
            final CountDownLatch selesai = new CountDownLatch(1);
            final String[] hasil = new String[1];
            new Thread(new Runnable() {
                @Override
                public void run() {
                    Socket socket = null;
                    try {
                        socket = new Socket();
                        socket.connect(new InetSocketAddress(hostBersih, portEfektif), 5000);
                        OutputStream out = socket.getOutputStream();
                        out.write(data);
                        out.flush();
                        hasil[0] = "{\"ok\":true}";
                    } catch (IOException ex) {
                        hasil[0] = "{\"ok\":false,\"error\":\"Gagal menyambung ke printer: " + pesanSingkat(ex) + ".\"}";
                    } catch (Exception ex) {
                        hasil[0] = "{\"ok\":false,\"error\":\"Gagal mengirim data ke printer.\"}";
                    } finally {
                        if (socket != null) {
                            try {
                                socket.close();
                            } catch (IOException diabaikan) {
                                // Abaikan.
                            }
                        }
                        selesai.countDown();
                    }
                }
            }).start();
            return tunggu(selesai, hasil);
        }

        @JavascriptInterface
        public String cariWifi() {
            try {
                WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wifi == null) {
                    return "{\"ok\":false,\"error\":\"WiFi tidak tersedia di perangkat ini.\"}";
                }
                DhcpInfo dhcp = wifi.getDhcpInfo();
                if (dhcp == null || dhcp.ipAddress == 0) {
                    return "{\"ok\":false,\"error\":\"HP belum terhubung ke WiFi. Hubungkan HP ke WiFi yang sama dengan printer.\"}";
                }
                final int ipSendiri = dhcp.ipAddress;
                final int jaringan = ipSendiri & dhcp.netmask;
                final AtomicBoolean ditemukan = new AtomicBoolean(false);
                final String[] hasil = new String[1];
                final CountDownLatch selesai = new CountDownLatch(254);
                ExecutorService pool = Executors.newFixedThreadPool(32);
                for (int h = 1; h <= 254; h++) {
                    final int hostInt = jaringan | h;
                    if (hostInt == ipSendiri) {
                        selesai.countDown();
                        continue;
                    }
                    final String host = inetToString(hostInt);
                    pool.execute(new Runnable() {
                        @Override
                        public void run() {
                            try {
                                if (!ditemukan.get()) {
                                    Socket s = new Socket();
                                    try {
                                        s.connect(new InetSocketAddress(host, 9100), 300);
                                        if (ditemukan.compareAndSet(false, true)) {
                                            hasil[0] = "{\"ok\":true,\"host\":\"" + host + "\"}";
                                        }
                                    } catch (Exception diabaikan) {
                                        // Bukan printer di alamat ini.
                                    } finally {
                                        try {
                                            s.close();
                                        } catch (IOException diabaikan2) {
                                            // Abaikan.
                                        }
                                    }
                                }
                            } finally {
                                selesai.countDown();
                            }
                        }
                    });
                }
                pool.shutdown();
                try {
                    selesai.await(8, TimeUnit.SECONDS);
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                }
                pool.shutdownNow();
                if (hasil[0] == null) {
                    return "{\"ok\":false,\"error\":\"Printer WiFi tidak ditemukan. Pastikan printer terhubung ke WiFi yang sama dengan HP.\"}";
                }
                return hasil[0];
            } catch (Exception ex) {
                return "{\"ok\":false,\"error\":\"Gagal mencari printer WiFi.\"}";
            }
        }

        /** Android menyimpan DhcpInfo.ipAddress/netmask dalam little-endian. */
        private String inetToString(int alamat) {
            return (alamat & 0xff) + "." + ((alamat >> 8) & 0xff) + "." + ((alamat >> 16) & 0xff) + "." + ((alamat >> 24) & 0xff);
        }

        private String tunggu(CountDownLatch selesai, String[] hasil) {
            try {
                if (!selesai.await(BATAS_WAKTU_DETIK, TimeUnit.SECONDS)) {
                    return "{\"ok\":false,\"error\":\"Waktu koneksi habis.\"}";
                }
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                return "{\"ok\":false,\"error\":\"Cetak dibatalkan.\"}";
            }
            return hasil[0] == null ? "{\"ok\":false,\"error\":\"Gagal mencetak.\"}" : hasil[0];
        }

        private String pesanSingkat(IOException ex) {
            String m = ex.getMessage();
            if (m == null || m.trim().isEmpty()) {
                return ex.getClass().getSimpleName();
            }
            int baris = m.indexOf('\n');
            if (baris >= 0) {
                m = m.substring(0, baris);
            }
            return m.length() > 90 ? m.substring(0, 90) : m;
        }
    }
}
