package quest.mtf.hrt;

import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Intent;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Base64;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.OutputStream;
import java.util.UUID;

// 只共享用户本次选择的图片。接收方凭临时 URI 读取，不写入公共相册。
public final class SharedPicture extends ContentProvider {
    private static volatile Picture current;

    private static final class Picture {
        final Uri uri;
        final byte[] bytes;
        Picture(String name, String data) {
            uri = Uri.parse("content://quest.mtf.hrt.picture/" + UUID.randomUUID()).buildUpon().appendPath(name).build();
            bytes = Base64.decode(data, Base64.DEFAULT);
        }
    }

    static Intent send(String name, String data) {
        Picture picture = new Picture(name, data);
        current = picture;
        Intent intent = new Intent(Intent.ACTION_SEND).setType("image/png")
            .putExtra(Intent.EXTRA_STREAM, picture.uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(ClipData.newRawUri(name, picture.uri));
        return intent;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return "image/png"; }

    @Override public Cursor query(Uri uri, String[] columns, String selection, String[] args, String order) {
        Picture picture = current;
        if (picture == null || !picture.uri.equals(uri)) return null;
        if (columns == null) columns = new String[]{ OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE };
        MatrixCursor cursor = new MatrixCursor(columns);
        MatrixCursor.RowBuilder row = cursor.newRow();
        for (String column : columns) {
            if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(uri.getLastPathSegment());
            else if (OpenableColumns.SIZE.equals(column)) row.add(picture.bytes.length);
            else row.add(null);
        }
        return cursor;
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        Picture picture = current;
        if (picture == null || !picture.uri.equals(uri) || !"r".equals(mode)) throw new FileNotFoundException();
        return openPipeHelper(uri, getType(uri), null, picture.bytes, (fd, path, mime, opts, bytes) -> {
            try (OutputStream out = new ParcelFileDescriptor.AutoCloseOutputStream(fd)) {
                out.write(bytes);
            } catch (IOException cancelled) {
                // 接收方取消读取。
            }
        });
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues values, String where, String[] args) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String where, String[] args) { throw new UnsupportedOperationException(); }
}
