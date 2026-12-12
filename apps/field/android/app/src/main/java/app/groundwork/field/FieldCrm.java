package app.groundwork.field;

import android.app.Activity;
import android.content.Context;
import android.net.Uri;
import android.os.CancellationSignal;
import android.util.Log;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.core.content.ContextCompat;
import androidx.credentials.ClearCredentialStateRequest;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.ClearCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;

import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseNetworkException;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthInvalidCredentialsException;
import com.google.firebase.auth.FirebaseAuthInvalidUserException;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;
import com.google.firebase.firestore.DocumentReference;
import com.google.firebase.firestore.DocumentSnapshot;
import com.google.firebase.firestore.FieldValue;
import com.google.firebase.firestore.FirebaseFirestore;
import com.google.firebase.firestore.FirebaseFirestoreException;
import com.google.firebase.firestore.FirebaseFirestoreSettings;
import com.google.firebase.firestore.MemoryCacheSettings;
import com.google.firebase.firestore.Source;
import com.google.firebase.storage.FirebaseStorage;
import com.google.firebase.storage.StorageMetadata;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.UUID;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.function.Consumer;

final class FieldCrm {
    private static final String TAG = "GroundworkSignIn";

    record Project(String id, String name, String address, String option) {}
    record ProjectContext(String projectId, String ownerId, String projectName, String text) {}

    private static final class CrmException extends Exception {
        CrmException(String message) { super(message); }
    }

    private static final class Database {
        static final FirebaseFirestore INSTANCE = open();

        private static FirebaseFirestore open() {
            FirebaseFirestore database = FirebaseFirestore.getInstance();
            database.setFirestoreSettings(new FirebaseFirestoreSettings.Builder(database.getFirestoreSettings())
                    .setLocalCacheSettings(MemoryCacheSettings.newBuilder().build()).build());
            return database;
        }
    }

    private static int googleClientIdResource(Context context) {
        return context.getResources().getIdentifier("default_web_client_id", "string", context.getPackageName());
    }

    static boolean isAvailable(Context context) {
        return FieldNoteSummary.isAvailable(context) && googleClientIdResource(context) != 0;
    }

    private static DocumentReference userDocument() throws CrmException {
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        if (user == null || !user.isEmailVerified()) {
            throw new CrmException("Sign in with the Google account you use for Landscape Logics.");
        }
        return Database.INSTANCE.collection("users").document(user.getUid());
    }

    private static String text(Object value) {
        return value instanceof String string ? string.trim() : "";
    }

    private static List<Project> projects() throws Exception {
        List<Project> projects = new ArrayList<>();
        for (DocumentSnapshot doc : Tasks.await(userDocument().collection("projects").get(Source.SERVER))) {
            if (Boolean.TRUE.equals(doc.getBoolean("deleted")) || !(doc.get("meta") instanceof Map<?, ?> meta)) continue;
            String name = text(meta.get("name"));
            projects.add(new Project(doc.getId(), name.isEmpty() ? "Untitled project" : name,
                    text(meta.get("address")), text(meta.get("optionLabel"))));
        }
        projects.sort(Comparator.comparing(Project::name, String.CASE_INSENSITIVE_ORDER));
        return projects;
    }

    private static ProjectContext loadContext(Project project) throws Exception {
        DocumentReference user = userDocument();
        DocumentReference reference = user.collection("projects").document(project.id());
        DocumentSnapshot record = Tasks.await(reference.get(Source.SERVER));
        Long count = record.getLong("chunks");
        Long version = record.getLong("version");
        String changed = "The project changed or was removed. Refresh and try again.";
        if (!record.exists() || Boolean.TRUE.equals(record.getBoolean("deleted"))
                || count == null || count < 1 || version == null) throw new CrmException(changed);
        if (count > 64) throw new CrmException("This project is too large to load on the phone.");

        StringBuilder json = new StringBuilder();
        for (int index = 0; index < count; index++) {
            DocumentSnapshot chunk = Tasks.await(reference.collection("chunks")
                    .document(version + "_" + index).get(Source.SERVER));
            String part = chunk.getString("d");
            if (part == null) throw new CrmException(changed);
            json.append(part);
        }

        JSONObject crm = new JSONObject(json.toString()).optJSONObject("crm");
        List<String> blocks = new ArrayList<>();
        String clientId = crm == null ? "" : text(crm.opt("clientId"));
        if (clientId.isEmpty()) clientId = text(record.get("meta.clientId"));
        if (!clientId.isEmpty() && !clientId.contains("/")) {
            DocumentSnapshot client = Tasks.await(user.collection("clients").document(clientId).get(Source.SERVER));
            String notes = text(client.get("rec.notes"));
            if (!notes.isEmpty() && !Boolean.TRUE.equals(client.getBoolean("deleted"))) {
                blocks.add("Client notes and wish list\n" + notes);
            }
        }
        JSONArray revisions = crm == null ? null : crm.optJSONArray("revisions");
        if (revisions != null) {
            List<String> requests = new ArrayList<>();
            for (int index = 0; index < revisions.length(); index++) {
                JSONObject revision = revisions.optJSONObject(index);
                if (revision == null || revision.optBoolean("done")) continue;
                String request = text(revision.opt("text"));
                if (!request.isEmpty()) requests.add("• " + request);
            }
            if (!requests.isEmpty()) blocks.add("Open change requests\n" + String.join("\n", requests));
        }
        if (!user.getId().equals(userDocument().getId())) {
            throw new CrmException("Your Landscape Logics account changed. Reopen the CRM to try again.");
        }
        return new ProjectContext(project.id(), user.getId(), project.name(), String.join("\n\n", blocks));
    }

    static Task<Void> saveSummary(
            String text, String id, String visitId, ProjectContext context) {
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        if (user == null || !user.isEmailVerified() || !user.getUid().equals(context.ownerId())) {
            return Tasks.forException(new CrmException("Sign in with the account that owns this project."));
        }
        DocumentReference project = Database.INSTANCE.collection("users").document(user.getUid())
                .collection("projects").document(context.projectId());
        DocumentReference summary = project.collection("fieldSummaries").document(id);
        return Database.INSTANCE.runTransaction(transaction -> {
            DocumentSnapshot record = transaction.get(project);
            if (!record.exists() || Boolean.TRUE.equals(record.getBoolean("deleted"))) {
                throw new FirebaseFirestoreException(
                        "The project was removed.", FirebaseFirestoreException.Code.NOT_FOUND);
            }
            DocumentSnapshot previous = transaction.get(summary);
            if (!previous.exists()) {
                Map<String, Object> fields = new HashMap<>();
                fields.put("schemaVersion", 1);
                fields.put("text", text);
                fields.put("visitId", visitId);
                fields.put("reviewedAt", FieldValue.serverTimestamp());
                transaction.set(summary, fields);
            } else if (!text.equals(previous.getString("text")) || !visitId.equals(previous.getString("visitId"))) {
                throw new FirebaseFirestoreException(
                        "A different summary already uses this ID.", FirebaseFirestoreException.Code.ALREADY_EXISTS);
            }
            return null;
        });
    }

    static String cloudUserId(Context context) {
        if (FirebaseApp.getApps(context).isEmpty()) return null;
        FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
        return user != null && user.isEmailVerified() ? user.getUid() : null;
    }

    static JSONArray cloudInbox(Context context) throws Exception {
        DocumentReference user = userDocument();
        var query = user.collection("fieldVisits")
                .orderBy("updatedAt", com.google.firebase.firestore.Query.Direction.DESCENDING).limit(50);
        JSONArray entries = new JSONArray();
        for (DocumentSnapshot row : Tasks.await(query.get(Source.SERVER))) {
            var updated = row.getTimestamp("updatedAt");
            entries.put(FieldData.obj("id", row.getId(), "title", row.getString("title"),
                    "updated", updated == null ? 0 : updated.toDate().getTime(),
                    "bytes", row.getLong("bytes"), "revision", row.getLong("revision"),
                    "ownerId", user.getId(), "packageId", row.getString("packageId")));
        }
        if (!user.getId().equals(cloudUserId(context))) throw new CrmException("Your Landscape Logics account changed.");
        return entries;
    }

    static void downloadCloudVisit(Context context, JSONObject entry, File destination) throws Exception {
        String owner = entry.getString("ownerId");
        if (!owner.equals(cloudUserId(context))) throw new CrmException("Your Landscape Logics account changed.");
        String path = "users/" + owner + "/fieldVisits/" + entry.getString("id") + "/" + entry.getString("packageId");
        File folder = destination.getParentFile();
        if (folder != null && !folder.isDirectory() && !folder.mkdirs()) throw new CrmException("Could not open the export folder.");
        Tasks.await(FirebaseStorage.getInstance().getReference().child(path).getFile(destination));
        if (!owner.equals(cloudUserId(context))) {
            destination.delete();
            throw new CrmException("Your Landscape Logics account changed.");
        }
    }

    static int uploadVisit(Context context, JSONObject visit, File zip, String owner) throws Exception {
        DocumentReference user = userDocument();
        if (!owner.equals(user.getId())) throw new CrmException("Your Landscape Logics account changed.");
        String id = visit.getString("id");
        int revision = visit.getInt("revision");
        DocumentReference index = user.collection("fieldVisits").document(id);
        Long remote = Tasks.await(index.get(Source.SERVER)).getLong("revision");
        if (remote != null && remote >= revision) return remote.intValue();

        long bytes = zip.length();
        if (bytes <= 4 || bytes > 120 * 1024 * 1024) throw new CrmException("The visit ZIP exceeds the cloud upload limit.");
        String packageId = UUID.randomUUID() + ".zip";
        String path = "users/" + owner + "/fieldVisits/" + id + "/" + packageId;
        var metadata = new StorageMetadata.Builder().setContentType("application/zip").build();
        Tasks.await(FirebaseStorage.getInstance().getReference().child(path).putFile(Uri.fromFile(zip), metadata));
        if (!owner.equals(cloudUserId(context))) throw new CrmException("Your Landscape Logics account changed.");
        String title = visit.optString("title", "Field visit");
        if (title.trim().isEmpty()) title = "Field visit";
        Map<String, Object> fields = new HashMap<>();
        fields.put("schemaVersion", 1);
        fields.put("revision", revision);
        fields.put("title", title.substring(0, title.offsetByCodePoints(0, Math.min(title.codePointCount(0, title.length()), 240))));
        fields.put("projectId", visit.isNull("projectId") ? "" : visit.optString("projectId"));
        fields.put("updatedAt", FieldValue.serverTimestamp());
        fields.put("bytes", bytes);
        fields.put("packageId", packageId);
        return Tasks.await(Database.INSTANCE.runTransaction(transaction -> {
            Long current = transaction.get(index).getLong("revision");
            if (current != null && current >= revision) return current.intValue();
            transaction.set(index, fields);
            return revision;
        }));
    }

    static final class Picker {
        private final Activity activity;
        private final Executor background;
        private final Executor main;
        private final Consumer<ProjectContext> onSelect;
        private final Runnable afterSignIn;
        private final CredentialManager credentials;
        private final CancellationSignal signInCancellation = new CancellationSignal();
        private final AlertDialog dialog;
        private final LinearLayout content;
        private List<Project> projects;
        private String status = "";
        private boolean loading;

        Picker(Activity activity, Executor background, Consumer<ProjectContext> onSelect) {
            this(activity, background, onSelect, null);
        }

        Picker(Activity activity, Executor background, Consumer<ProjectContext> onSelect, Runnable afterSignIn) {
            this.afterSignIn = afterSignIn;
            this.activity = activity;
            this.background = background;
            this.onSelect = onSelect;
            main = ContextCompat.getMainExecutor(activity);
            credentials = CredentialManager.create(activity);
            ScrollView scroll = new ScrollView(activity);
            content = new LinearLayout(activity);
            content.setOrientation(LinearLayout.VERTICAL);
            int padding = Math.round(20 * activity.getResources().getDisplayMetrics().density);
            content.setPadding(padding, 0, padding, 0);
            scroll.addView(content);
            dialog = new AlertDialog.Builder(activity).setTitle("Landscape Logics CRM")
                    .setView(scroll).setNegativeButton("Close", null).show();
            dialog.setOnDismissListener(ignored -> signInCancellation.cancel());
            if (FirebaseAuth.getInstance().getCurrentUser() != null) loadProjects();
            else render();
        }

        void dismiss() { dialog.dismiss(); }

        private void button(String title, Runnable action) {
            Button button = new Button(activity);
            button.setAllCaps(false);
            button.setText(title);
            button.setEnabled(!loading);
            button.setOnClickListener(view -> action.run());
            content.addView(button);
        }

        private void label(String text) {
            TextView label = new TextView(activity);
            label.setText(text);
            content.addView(label);
        }

        private void render() {
            content.removeAllViews();
            FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
            if (user == null) button("Sign in with Google", this::signIn);
            else {
                label(user.getEmail());
                button("Sign out", () -> signOut(""));
                if (projects == null) button("Load projects", this::loadProjects);
                else if (projects.isEmpty()) label("No synced projects found.");
                else {
                    for (Project project : projects) {
                        List<String> details = new ArrayList<>();
                        if (!project.address().isEmpty()) details.add(project.address());
                        if (!project.option().isEmpty()) details.add(project.option());
                        String title = project.name() + (details.isEmpty() ? "" : "\n" + String.join(" · ", details));
                        button(title, () -> load(() -> loadContext(project), context -> {
                            onSelect.accept(context);
                            dismiss();
                        }));
                    }
                }
            }
            if (loading) content.addView(new ProgressBar(activity));
            if (!status.isEmpty()) label(status);
        }

        private void loadProjects() {
            load(FieldCrm::projects, result -> projects = result);
        }

        private interface Read<T> { T read() throws Exception; }

        private <T> void load(Read<T> read, Consumer<T> success) {
            loading = true;
            status = "";
            render();
            CompletableFuture.supplyAsync(() -> {
                try {
                    FirebaseUser user = FirebaseAuth.getInstance().getCurrentUser();
                    // Firestore server reads can report an expired Auth session as UNAVAILABLE.
                    if (user != null) Tasks.await(user.getIdToken(false));
                    return read.read();
                } catch (Exception error) {
                    throw new CompletionException(error);
                }
            }, background).whenCompleteAsync((value, error) -> {
                if (!dialog.isShowing()) return;
                loading = false;
                if (error == null) success.accept(value);
                else showReadError(error);
                if (dialog.isShowing()) render();
            }, main);
        }

        private void showReadError(Throwable error) {
            while ((error instanceof CompletionException || error instanceof ExecutionException)
                    && error.getCause() != null) {
                error = error.getCause();
            }
            String message = error.getMessage();
            if (error instanceof FirebaseAuthInvalidUserException
                    || (message != null && message.contains("INVALID_REFRESH_TOKEN"))
                    || (error instanceof FirebaseFirestoreException firestore
                    && firestore.getCode() == FirebaseFirestoreException.Code.UNAUTHENTICATED)) {
                signOut("Your Google session expired. Sign in with Google again to load your projects.");
                return;
            }
            if (error instanceof CrmException) {
                status = error.getMessage();
                return;
            }
            if (error instanceof FirebaseNetworkException) {
                status = "Couldn’t reach Landscape Logics. Check your connection and tap Load projects to try again.";
                return;
            }
            if (error instanceof FirebaseFirestoreException firestore) {
                status = switch (firestore.getCode()) {
                    case PERMISSION_DENIED -> "This Google account can’t access the CRM. Use the account you use in Studio or ask your Landscape Logics admin to check access.";
                    case UNAVAILABLE, DEADLINE_EXCEEDED -> "Couldn’t reach Landscape Logics. Check your connection and tap Load projects to try again.";
                    default -> "Couldn’t load the CRM. Tap Load projects to try again.";
                };
                return;
            }
            status = "Couldn’t load the CRM. Tap Load projects to try again.";
        }

        private void signIn() {
            loading = true;
            status = "";
            render();
            String clientId = activity.getString(googleClientIdResource(activity));
            var option = new GetSignInWithGoogleOption.Builder(clientId).build();
            var request = new GetCredentialRequest.Builder().addCredentialOption(option).build();
            credentials.getCredentialAsync(activity, request, signInCancellation, main, new CredentialManagerCallback<>() {
                @Override public void onResult(GetCredentialResponse result) {
                    if (!dialog.isShowing()) return;
                    if (!(result.getCredential() instanceof CustomCredential credential)
                            || !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())) {
                        signInFailed(new IllegalStateException("Unexpected credential type"));
                        return;
                    }
                    try {
                        String token = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                        FirebaseAuth.getInstance().signInWithCredential(GoogleAuthProvider.getCredential(token, null))
                                .addOnCompleteListener(main, task -> {
                                    if (!dialog.isShowing()) return;
                                    if (task.isSuccessful()) {
                                        if (afterSignIn == null) loadProjects();
                                        else {
                                            dismiss();
                                            afterSignIn.run();
                                        }
                                    }
                                    else signInFailed(task.getException());
                                });
                    } catch (RuntimeException error) {
                        signInFailed(error);
                    }
                }
                @Override public void onError(@NonNull GetCredentialException error) { signInFailed(error); }
            });
        }

        private void signInFailed(Exception error) {
            Log.w(TAG, "Google sign-in failed", error);
            if (!dialog.isShowing()) return;
            loading = false;
            status = signInFailureMessage(error);
            render();
        }

        private void signOut(String message) {
            FirebaseAuth.getInstance().signOut();
            projects = null;
            status = message;
            credentials.clearCredentialStateAsync(new ClearCredentialStateRequest(), null, main,
                    new CredentialManagerCallback<Void, ClearCredentialException>() {
                        @Override public void onResult(Void result) {}
                        @Override public void onError(@NonNull ClearCredentialException error) {}
                    });
            render();
        }
    }

    /** The account itself is rarely the problem, so say what actually failed. */
    static String signInFailureMessage(Exception error) {
        if (error instanceof GetCredentialCancellationException) return "";
        String message = error == null || error.getMessage() == null ? "" : error.getMessage();
        // Google rejects the app before checking the account when this build's signing certificate
        // (SHA-1) or the web client ID isn't registered for app.groundwork.field in Firebase.
        if (message.contains("28444") || message.contains("Developer console is not set up correctly")
                || message.contains("DEVELOPER_ERROR") || message.contains("audience")) {
            return "Google sign-in isn’t set up for this build of the app. Install the signed Landscape Logics build, "
                    + "or add this build’s SHA-1 certificate fingerprint to the Android app in Firebase.";
        }
        if (error instanceof NoCredentialException) {
            return "No Google account is available. Add your Landscape Logics Google account to this phone and try again.";
        }
        if (error instanceof FirebaseNetworkException) {
            return "Couldn’t reach Landscape Logics. Check your connection and try again.";
        }
        if (error instanceof FirebaseAuthInvalidCredentialsException) {
            return "Landscape Logics didn’t accept this Google sign-in. Try again, or check the Firebase setup for this build.";
        }
        return "Couldn’t sign in with Google. Try again.";
    }
}
