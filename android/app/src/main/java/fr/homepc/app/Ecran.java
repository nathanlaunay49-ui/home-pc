package fr.homepc.app;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Message;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.Scanner;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Affiche HOME PC, servi par le PC, et ajoute ce qu'une page web ne sait pas faire :
 * accepter le certificat du PC relié (et aucun autre), envoyer le signal d'allumage, s'ouvrir quand le PC est éteint.
 * L'interface vient toujours du PC : ses mises à jour arrivent ici sans réinstaller l'application.
 */
public class Ecran extends Activity {
    private static final String LOCAL = "app.homepc.invalid", ACCUEIL = "https://" + LOCAL + "/";
    private static final int DEMANDE_DROITS = 1, DEMANDE_FICHIER = 2;

    private WebView page;
    private SharedPreferences memoire;
    private final ExecutorService reseau = Executors.newSingleThreadExecutor();
    private PermissionRequest attente;
    private ValueCallback<Uri[]> fichier;
    private volatile String raisonEchec = "";

    private String ip() { return memoire.getString("ip", ""); }

    /** Un seul relais pour toute l'application, même si Android refait la fenêtre. */
    private static Relais relais;

    private void preparerRelais() {
        try {
            if (relais == null) relais = new Relais();
            relais.inconnu = () -> runOnUiThread(() -> { if (duPC(Uri.parse(String.valueOf(page.getUrl())))) accueil("inconnu"); });
            if (!ip().isEmpty()) relais.viser(ip(), Base64.decode(memoire.getString("autorite", ""), Base64.NO_WRAP));
        } catch (Exception e) {
            raisonEchec = "Le passage vers le PC n’a pas pu s’ouvrir. Redémarrez le téléphone, puis réessayez.";
        }
    }

    /** Ouvre la page du PC, une fois le secret du relais rangé dans la page. */
    private void ouvrirPC(String suite) {
        if (relais == null) { accueil("relier"); return; }
        CookieManager.getInstance().setCookie(Relais.ADRESSE, "app=" + relais.secret + "; HttpOnly; SameSite=Strict",
            fait -> page.loadUrl(Relais.ADRESSE + suite));
    }

    @Override
    protected void onCreate(Bundle etat) {
        super.onCreate(etat);
        memoire = getSharedPreferences("homepc", MODE_PRIVATE);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);

        page = new WebView(this);
        page.setBackgroundColor(getColor(R.color.fond));
        WebSettings r = page.getSettings();
        r.setJavaScriptEnabled(true);
        r.setDomStorageEnabled(true);
        r.setMediaPlaybackRequiresUserGesture(false); // la voix de SEVEN répond sans nouvel appui
        r.setSupportMultipleWindows(true); // les liens « Ouvrir ici » partent dans le navigateur
        r.setAllowFileAccess(false);
        r.setAllowContentAccess(false);
        r.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        r.setTextZoom(100);
        page.setWebViewClient(new Client());
        page.setWebChromeClient(new Chrome());
        page.addJavascriptInterface(new Pont(), "HOMEPC");

        FrameLayout cadre = new FrameLayout(this);
        cadre.setBackgroundColor(getColor(R.color.fond));
        cadre.addView(page);
        cadre.setOnApplyWindowInsetsListener(this::marges);
        setContentView(cadre);
        preparerRelais();
        page.loadUrl(ACCUEIL);
    }

    /** La page s'arrête au bord des barres du système et au-dessus du clavier. */
    @SuppressWarnings("deprecation")
    private WindowInsets marges(View v, WindowInsets i) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets b = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(b.left, b.top, b.right, b.bottom);
            return WindowInsets.CONSUMED;
        }
        v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
        return i.consumeSystemWindowInsets();
    }

    private boolean duPC(Uri u) {
        return "http".equals(u.getScheme()) && Relais.HOTE.equals(u.getHost()) && u.getPort() == Relais.PORT;
    }

    /** Ouvre la page intégrée. Le numéro oblige à la recharger, même si elle est déjà affichée avec la même demande. */
    private void accueil(String vue) { page.loadUrl(ACCUEIL + "?" + System.nanoTime() + "#" + vue); }

    private void dehors(Uri u) {
        if (!"https".equals(u.getScheme()) && !"http".equals(u.getScheme())) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            // pas de navigateur : rien à ouvrir
        }
    }

    private void dire(String fonction, String valeur) {
        runOnUiThread(() -> page.evaluateJavascript("window." + fonction + "?.(" + org.json.JSONObject.quote(valeur) + ")", null));
    }

    /** Ce que les pages peuvent demander. Seules la page intégrée et celle du PC relié s'affichent ici. */
    private class Pont {
        @JavascriptInterface public String ip() { return Ecran.this.ip(); }
        @JavascriptInterface public boolean peutAllumer() { return Reseau.signal(memoire.getString("carte", "")) != null; }

        @JavascriptInterface public void chercher() {
            reseau.execute(() -> dire("etatPC", Reseau.repond(Ecran.this.ip()) ? "present" : "absent"));
        }

        @JavascriptInterface public void entrer() { runOnUiThread(() -> ouvrirPC("")); }

        /** Première liaison : retient le certificat de ce PC, puis ouvre sa page avec le code. */
        @JavascriptInterface public void relier(String ip, String code) {
            if (!Reseau.adressePrivee(ip) || code == null || !code.matches("[\\w-]{6,64}")) { dire("echec", "Ce code n’est pas celui de HOME PC."); return; }
            reseau.execute(() -> {
                try {
                    byte[] a = Reseau.autorite(ip);
                    SharedPreferences.Editor e = memoire.edit();
                    if (!ip.equals(Ecran.this.ip())) e.remove("carte");
                    e.putString("ip", ip).putString("autorite", Base64.encodeToString(a, Base64.NO_WRAP)).commit();
                    if (relais != null) relais.viser(ip, a);
                    runOnUiThread(() -> ouvrirPC("#lier=" + code));
                } catch (Exception x) {
                    dire("echec", "Le PC ne répond pas. Vérifiez que HOME PC est lancé et que cet appareil est sur le même Wi-Fi.");
                }
            });
        }

        @JavascriptInterface public void reliaison(String raison) { raisonEchec = raison == null ? "" : raison; runOnUiThread(() -> accueil("relier")); }
        /** Pourquoi la dernière liaison a échoué, lu une seule fois par la page intégrée. */
        @JavascriptInterface public String raison() { String r = raisonEchec; raisonEchec = ""; return r; }
        @JavascriptInterface public void retenirCarte(String carte) { if (Reseau.signal(carte) != null) memoire.edit().putString("carte", carte).apply(); }
        @JavascriptInterface public void allumer() {
            reseau.execute(() -> dire("signalParti", Reseau.allumer(memoire.getString("carte", ""), Ecran.this.ip()) ? "oui" : "non"));
        }
        @JavascriptInterface public void garderEcran(boolean oui) {
            runOnUiThread(() -> { if (oui) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); });
        }
    }

    private class Client extends WebViewClient {
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest d) {
            Uri u = d.getUrl();
            if (duPC(u) || LOCAL.equals(u.getHost())) return false;
            dehors(u);
            return true;
        }

        /** Les pages intégrées viennent de l'application, jamais du réseau. */
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest d) {
            if (!LOCAL.equals(d.getUrl().getHost())) return null;
            String nom = d.getUrl().getPath();
            nom = nom == null || nom.length() < 2 ? "accueil.html" : nom.substring(1);
            try {
                return new WebResourceResponse(nom.endsWith(".js") ? "text/javascript" : "text/html", "utf-8", getAssets().open(nom));
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Absent", null, new ByteArrayInputStream(new byte[0]));
            }
        }

        @Override public void onReceivedError(WebView v, WebResourceRequest d, WebResourceError e) {
            if (d.isForMainFrame() && duPC(d.getUrl())) accueil("absent");
        }

        /** Android peut arrêter le moteur d'affichage pour libérer de la mémoire : on repart d'une fenêtre neuve. */
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
            if (v == page) recreate();
            return true;
        }

        @Override public void onPageFinished(WebView v, String url) {
            if (!duPC(Uri.parse(url))) return;
            v.clearHistory();
            try (Scanner f = new Scanner(getAssets().open("greffe.js"), "UTF-8").useDelimiter("\\A")) {
                v.evaluateJavascript(f.next(), null);
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    private class Chrome extends WebChromeClient {
        /** Le micro et l'appareil photo, seulement pour nos deux pages. */
        @Override public void onPermissionRequest(PermissionRequest d) {
            if (!duPC(d.getOrigin()) && !LOCAL.equals(d.getOrigin().getHost())) { d.deny(); return; }
            List<String> manque = new ArrayList<>();
            for (String r : d.getResources()) {
                String droit = droit(r);
                if (droit == null) { d.deny(); return; }
                if (checkSelfPermission(droit) != PackageManager.PERMISSION_GRANTED) manque.add(droit);
            }
            if (manque.isEmpty()) { d.grant(d.getResources()); return; }
            if (attente != null) attente.deny();
            attente = d;
            requestPermissions(manque.toArray(new String[0]), DEMANDE_DROITS);
        }

        @Override public void onPermissionRequestCanceled(PermissionRequest d) { if (attente == d) attente = null; }

        @Override public boolean onCreateWindow(WebView v, boolean dialogue, boolean geste, Message retour) {
            if (!geste) return false;
            WebView passage = new WebView(Ecran.this); // sert seulement à connaître l'adresse demandée
            passage.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest d) {
                    dehors(d.getUrl());
                    w.post(w::destroy);
                    return true;
                }
            });
            ((WebView.WebViewTransport) retour.obj).setWebView(passage);
            retour.sendToTarget();
            return true;
        }

        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> suite, FileChooserParams p) {
            if (fichier != null) fichier.onReceiveValue(null);
            fichier = suite;
            try {
                startActivityForResult(p.createIntent(), DEMANDE_FICHIER);
            } catch (ActivityNotFoundException e) {
                fichier = null;
                return false;
            }
            return true;
        }
    }

    private static String droit(String ressource) {
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(ressource)) return Manifest.permission.RECORD_AUDIO;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(ressource)) return Manifest.permission.CAMERA;
        return null;
    }

    @Override public void onRequestPermissionsResult(int demande, String[] droits, int[] reponses) {
        PermissionRequest d = attente;
        attente = null;
        if (demande != DEMANDE_DROITS || d == null) return;
        for (String r : d.getResources()) if (checkSelfPermission(droit(r)) != PackageManager.PERMISSION_GRANTED) { d.deny(); return; }
        d.grant(d.getResources());
    }

    @Override protected void onActivityResult(int demande, int reponse, Intent donnees) {
        if (demande != DEMANDE_FICHIER || fichier == null) return;
        fichier.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(reponse, donnees));
        fichier = null;
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() {
        String u = page.getUrl();
        if (u != null && u.startsWith(ACCUEIL) && u.endsWith("#relier") && !ip().isEmpty()) page.loadUrl(ACCUEIL); else moveTaskToBack(true);
    }

    @Override protected void onDestroy() {
        reseau.shutdown();
        page.destroy();
        super.onDestroy();
    }
}
