package app.groundwork.field;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(FieldMotion.class);
        super.onCreate(state);
        EdgeToEdge.enable(this);
    }
}
