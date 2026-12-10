package app.groundwork.field;

import com.google.firebase.appcheck.AppCheckProviderFactory;
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory;

final class FieldAppCheck {
    static AppCheckProviderFactory factory() {
        return PlayIntegrityAppCheckProviderFactory.getInstance();
    }
}
