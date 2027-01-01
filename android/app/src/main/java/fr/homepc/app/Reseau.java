package fr.homepc.app;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Proxy;
import java.net.Socket;
import java.net.URL;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collection;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

/** Ce que l'application fait elle-même sur le réseau de la maison. */
final class Reseau {
    static final int PORT = 8080, PORT_SUR = 8443;

    /** Une adresse de réseau domestique, écrite en chiffres. */
    static boolean adressePrivee(String ip) {
        if (ip == null || !ip.matches("(\\d{1,3}\\.){3}\\d{1,3}")) return false;
        String[] m = ip.split("\\.");
        int a = Integer.parseInt(m[0]), b = Integer.parseInt(m[1]);
        for (String x : m) if (Integer.parseInt(x) > 255) return false;
        return a == 10 || a == 192 && b == 168 || a == 172 && b >= 16 && b < 32;
    }

    static boolean repond(String ip) {
        try (Socket s = new Socket(Proxy.NO_PROXY)) {
            s.connect(new InetSocketAddress(ip, PORT_SUR), 1500);
            return true;
        } catch (IOException e) {
            android.util.Log.i("HOMEPC", "le PC ne répond pas : " + e.getClass().getSimpleName()); // jamais d'adresse dans le journal
            return false;
        }
    }

    static X509Certificate lire(byte[] der) throws Exception {
        return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(der));
    }

    /** Le certificat public de l'autorité du PC, lu une seule fois, pendant la liaison. */
    static byte[] autorite(String ip) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL("http://" + ip + ":" + PORT + "/certificat.cer").openConnection(Proxy.NO_PROXY);
        c.setConnectTimeout(4000);
        c.setReadTimeout(4000);
        c.setInstanceFollowRedirects(false);
        try (InputStream lu = c.getInputStream()) {
            if (c.getResponseCode() != 200) throw new IOException();
            ByteArrayOutputStream tout = new ByteArrayOutputStream();
            byte[] bloc = new byte[4096];
            for (int n; (n = lu.read(bloc)) > 0; ) {
                tout.write(bloc, 0, n);
                if (tout.size() > 20000) throw new IOException();
            }
            byte[] der = tout.toByteArray();
            if (lire(der).getBasicConstraints() < 0) throw new IOException();
            return der;
        } finally {
            c.disconnect();
        }
    }

    /** Vrai seulement pour un certificat signé par le PC relié, en cours de validité et fait pour cette adresse. */
    static boolean fiable(X509Certificate c, byte[] autorite, String ip) {
        try {
            X509Certificate a = lire(autorite);
            a.checkValidity();
            c.checkValidity();
            c.verify(a.getPublicKey());
            Collection<List<?>> noms = c.getSubjectAlternativeNames();
            if (noms != null) for (List<?> n : noms) if (Integer.valueOf(7).equals(n.get(0)) && ip.equals(n.get(1))) return true;
        } catch (Exception e) {
            // illisible, périmé ou signé par un autre : refusé
        }
        return false;
    }

    /** Le signal d'allumage : six octets FF, puis seize fois l'adresse de la carte réseau. */
    static byte[] signal(String carte) {
        if (carte == null || !carte.matches("([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}")) return null;
        String[] o = carte.split(":");
        byte[] s = new byte[102];
        for (int i = 0; i < s.length; i++) s[i] = i < 6 ? (byte) 0xFF : (byte) Integer.parseInt(o[i % 6], 16);
        return s;
    }

    static boolean allumer(String carte, String ip) {
        byte[] s = signal(carte);
        if (s == null) return false;
        Set<InetAddress> cibles = new LinkedHashSet<>();
        try {
            cibles.add(InetAddress.getByName("255.255.255.255"));
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces()))
                if (n.isUp() && !n.isLoopback()) for (InterfaceAddress a : n.getInterfaceAddresses()) if (a.getBroadcast() != null) cibles.add(a.getBroadcast());
            if (adressePrivee(ip)) cibles.add(InetAddress.getByName(ip));
        } catch (IOException e) {
            // on essaie avec les adresses déjà trouvées
        }
        boolean parti = false;
        try (DatagramSocket prise = new DatagramSocket()) {
            prise.setBroadcast(true);
            for (int fois = 0; fois < 3; fois++) for (InetAddress c : cibles) {
                try {
                    prise.send(new DatagramPacket(s, s.length, c, 9));
                    parti = true;
                } catch (IOException e) {
                    // une carte sans réseau n'empêche pas les autres
                }
            }
        } catch (IOException e) {
            return false;
        }
        return parti;
    }

    private Reseau() {}
}
