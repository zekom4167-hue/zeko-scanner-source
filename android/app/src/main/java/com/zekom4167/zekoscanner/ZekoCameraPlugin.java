package com.zekom4167.zekoscanner;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;

/**
 * كاميرا مكتوبة جوه التطبيق: بتطلب الإذن بنفسها، بتفتح كاميرا النظام،
 * وترجّع الصورة base64 للصفحة. مسار مستقل تمامًا عن إضافة كاباسيتور.
 */
@CapacitorPlugin(name = "ZekoCamera")
public class ZekoCameraPlugin extends Plugin {

    private static final int REQ_PERM = 8123;
    private static final int REQ_CAPTURE = 8124;

    private PluginCall pendingCall;
    private File pendingFile;

    @PluginMethod
    public void takePicture(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CAMERA)
                != PackageManager.PERMISSION_GRANTED) {
            pendingCall = call;
            ActivityCompat.requestPermissions(getActivity(),
                    new String[] { Manifest.permission.CAMERA }, REQ_PERM);
            return;
        }
        launch(call);
    }

    private void launch(PluginCall call) {
        pendingCall = call;
        try {
            File dir = new File(getContext().getCacheDir(), "camera");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("cannot create cache dir");
            pendingFile = new File(dir, "shot-" + System.currentTimeMillis() + ".jpg");
            Uri uri = FileProvider.getUriForFile(getContext(),
                    getContext().getPackageName() + ".fileprovider", pendingFile);
            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, uri);
            intent.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivityForResult(intent, REQ_CAPTURE);
        } catch (Exception e) {
            pendingCall = null;
            call.reject("camera-launch-failed: " + e.getMessage());
        }
    }

    @Override
    public void handleRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode != REQ_PERM) return;
        PluginCall call = pendingCall;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            if (call != null) launch(call);
        } else if (call != null) {
            pendingCall = null;
            call.reject("permission-denied");
        }
    }

    @Override
    protected void handleOnActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_CAPTURE) return;
        PluginCall call = pendingCall;
        pendingCall = null;
        if (call == null) return;
        if (resultCode != Activity.RESULT_OK) {
            call.reject("cancelled");
            return;
        }
        try {
            Bitmap bmp = BitmapFactory.decodeFile(pendingFile.getAbsolutePath());
            if (bmp == null) {
                call.reject("empty-image");
                return;
            }
            int max = 2600;
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (Math.max(w, h) > max) {
                float s = max / (float) Math.max(w, h);
                bmp = Bitmap.createScaledBitmap(bmp, Math.round(w * s), Math.round(h * s), true);
            }
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 92, out);
            JSObject ret = new JSObject();
            ret.put("base64", Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP));
            ret.put("format", "jpeg");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("read-failed: " + e.getMessage());
        }
    }
}
