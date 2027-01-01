package fr.homepc.app;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Proxy;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.Base64;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Le passage entre la page et le PC, dans le téléphone : la page parle à cette adresse interne, et le relais parle au PC en https.
 * Il n'accepte que le certificat du PC relié, et ne sert que cette application, reconnue à un secret tiré à chaque lancement.
 */
final class Relais {
    static final String HOTE = "homepc.localhost"; // « localhost » ne sort jamais du téléphone, et la page y a droit au micro
    static final int PORT = 47813; // fixe : la liaison est rangée par adresse
    static final String ADRESSE = "http://" + HOTE + ":" + PORT + "/";

    /** Le certificat présenté n'est pas celui du PC relié. */
    private static final class Inconnu extends CertificateException {}

    final String secret;
    volatile String ip = "";
    volatile Runnable inconnu;
    private volatile SSLContext chiffre;
    private final ServerSocket ecoute;
    private final ExecutorService fils = Executors.newCachedThreadPool();

    Relais() throws IOException {
        byte[] hasard = new byte[24];
        new SecureRandom().nextBytes(hasard);
        secret = Base64.getUrlEncoder().withoutPadding().encodeToString(hasard);
        ecoute = new ServerSocket();
        ecoute.setReuseAddress(true);
        ecoute.bind(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}), PORT));
        fils.execute(this::accueillir);
    }

    /** Choisit le PC. Une nouvelle session à chaque fois : rien n'est repris d'un PC précédent. */
    void viser(String ip, byte[] autorite) throws Exception {
        SSLContext c = SSLContext.getInstance("TLS");
        c.init(null, new TrustManager[]{new X509TrustManager() {
            @Override public void checkClientTrusted(X509Certificate[] suite, String genre) throws CertificateException { throw new Inconnu(); }
            @Override public void checkServerTrusted(X509Certificate[] suite, String genre) throws CertificateException {
                if (suite == null || suite.length == 0 || !Reseau.fiable(suite[0], autorite, ip)) throw new Inconnu();
            }
            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }}, null);
        this.ip = ip;
        chiffre = c;
    }

    private void accueillir() {
        while (true) {
            try {
                Socket page = ecoute.accept();
                fils.execute(() -> servir(page));
            } catch (IOException e) {
                if (ecoute.isClosed()) return;
            }
        }
    }

    private void servir(Socket page) {
        try (Socket p = page) {
            p.setSoTimeout(60000);
            InputStream lu = new BufferedInputStream(p.getInputStream());
            String demande = entetes(lu);
            if (demande == null) return;
            String reecrite = reecrire(demande, secret, ip);
            if (reecrite == null) {
                p.getOutputStream().write("HTTP/1.0 403 Refus\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
                return;
            }
            p.setSoTimeout(0);
            try (SSLSocket pc = versPC()) {
                pc.getOutputStream().write(reecrite.getBytes(StandardCharsets.ISO_8859_1));
                fils.execute(() -> {
                    try { copier(lu, pc.getOutputStream()); } catch (IOException e) { fermer(pc); }
                });
                copier(pc.getInputStream(), p.getOutputStream());
            }
        } catch (IOException e) {
            // PC ou page parti : la page voit une coupure, comme pour n'importe quelle panne
        }
    }

    private SSLSocket versPC() throws IOException {
        SSLContext c = chiffre;
        if (c == null) throw new IOException();
        Socket brut = new Socket(Proxy.NO_PROXY);
        try {
            brut.connect(new InetSocketAddress(ip, Reseau.PORT_SUR), 4000);
            brut.setTcpNoDelay(true); // la souris doit suivre le doigt
            brut.setSoTimeout(10000);
            SSLSocket s = (SSLSocket) c.getSocketFactory().createSocket(brut, ip, Reseau.PORT_SUR, true);
            s.startHandshake();
            s.setSoTimeout(0);
            return s;
        } catch (IOException e) {
            fermer(brut);
            for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof Inconnu) { Runnable r = inconnu; if (r != null) r.run(); break; }
            throw e;
        }
    }

    private static String entetes(InputStream lu) throws IOException {
        ByteArrayOutputStream tout = new ByteArrayOutputStream();
        for (int o, fin = 0; (o = lu.read()) >= 0; ) {
            tout.write(o);
            fin = o == (fin % 2 == 0 ? '\r' : '\n') ? fin + 1 : o == '\r' ? 1 : 0;
            if (fin == 4) return new String(tout.toByteArray(), StandardCharsets.ISO_8859_1);
            if (tout.size() > 65536) return null;
        }
        return null;
    }

    /** Vérifie que la demande vient de notre page, puis l'adresse au PC. Rend null si elle vient d'ailleurs. */
    static String reecrire(String demande, String secret, String ip) {
        String[] lignes = demande.split("\r\n");
        String pc = ip + ":" + Reseau.PORT_SUR;
        StringBuilder s = new StringBuilder(lignes[0]).append("\r\n");
        boolean hote = false, clef = false, montee = false;
        for (int i = 1; i < lignes.length; i++) {
            int deux = lignes[i].indexOf(':');
            if (deux <= 0) return null;
            String nom = lignes[i].substring(0, deux).toLowerCase(java.util.Locale.ROOT), valeur = lignes[i].substring(deux + 1).trim();
            switch (nom) {
                case "host":
                    if (hote || !valeur.equals(HOTE + ":" + PORT)) return null;
                    hote = true;
                    s.append("Host: ").append(pc).append("\r\n");
                    break;
                case "origin":
                    if (!(valeur + "/").equals(ADRESSE)) return null;
                    s.append("Origin: https://").append(pc).append("\r\n");
                    break;
                case "cookie":
                    for (String c : valeur.split("; ?")) clef |= c.equals("app=" + secret);
                    break; // le secret ne sort pas du téléphone
                case "connection":
                case "referer":
                    break;
                case "upgrade":
                    montee = true;
                    // suite
                default:
                    s.append(lignes[i]).append("\r\n");
            }
        }
        if (!hote || !clef) return null;
        return s.append("Connection: ").append(montee ? "Upgrade" : "close").append("\r\n\r\n").toString();
    }

    private static void copier(InputStream de, OutputStream vers) throws IOException {
        byte[] bloc = new byte[16384];
        for (int n; (n = de.read(bloc)) >= 0; ) { vers.write(bloc, 0, n); vers.flush(); }
    }

    private static void fermer(Socket s) {
        try { s.close(); } catch (IOException e) { /* déjà fermé */ }
    }
}
