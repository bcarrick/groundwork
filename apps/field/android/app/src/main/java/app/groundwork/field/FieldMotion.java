package app.groundwork.field;

import android.content.Context;
import android.hardware.*;
import android.location.Location;
import org.json.JSONObject;
import static app.groundwork.field.FieldData.*;

final class FieldMotion implements SensorEventListener {
    private final SensorManager manager;
    private final Sensor rotation;
    private final boolean magnetic;
    private final float[] matrix = new float[9];
    private Double tilt, heading;

    FieldMotion(Context context) {
        manager = context.getSystemService(SensorManager.class);
        Sensor compass = manager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
        magnetic = compass != null;
        rotation = magnetic ? compass : manager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR);
    }
    void start() { if (rotation != null) manager.registerListener(this, rotation, SensorManager.SENSOR_DELAY_UI); }
    void stop() { manager.unregisterListener(this); tilt = null; heading = null; }

    JSONObject pose(Location location) {
        Double azimuth = heading;
        String reference = azimuth == null ? null : "magnetic";
        if (azimuth != null && location != null) {
            GeomagneticField field = new GeomagneticField((float) location.getLatitude(),
                    (float) location.getLongitude(), (float) location.getAltitude(), location.getTime());
            azimuth = (azimuth + field.getDeclination() + 360) % 360;
            reference = "true";
        }
        return obj("heading", azimuth, "lookDown", tilt, "reference", reference);
    }

    @Override public void onAccuracyChanged(Sensor sensor, int accuracy) {}
    @Override public void onSensorChanged(SensorEvent event) {
        SensorManager.getRotationMatrixFromVector(matrix, event.values);
        double east = -matrix[2], north = -matrix[5];
        tilt = Math.toDegrees(Math.asin(Math.max(-1, Math.min(1, matrix[8]))));
        heading = magnetic && event.accuracy != SensorManager.SENSOR_STATUS_UNRELIABLE && Math.hypot(east, north) > 0.08
                ? (Math.toDegrees(Math.atan2(east, north)) + 360) % 360 : null;
    }
}
