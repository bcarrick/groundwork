package app.groundwork.field;

import com.google.firebase.appcheck.AppCheckProviderFactory;
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory;

final class FieldAppCheck {
    static AppCheckProviderFactory factory() {
        return DebugAppCheckProviderFactory.getInstance();
    }
}
