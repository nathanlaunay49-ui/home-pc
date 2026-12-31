"""Connexion chiffrée entre le téléphone et ce PC.

Les navigateurs n'autorisent le micro que sur une adresse https. Ce PC crée donc sa propre autorité,
que le téléphone accepte une fois. Elle ne peut garantir que des adresses de réseau domestique :
même volée, elle ne permettrait pas d'imiter un vrai site.
"""
import datetime
import ipaddress
import os
import platform

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import ExtendedKeyUsageOID, NameOID

RESEAUX = ("192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12", "169.254.0.0/16", "127.0.0.0/8")
UN_JOUR = datetime.timedelta(days=1)


def maintenant():
    return datetime.datetime.now(datetime.timezone.utc)


def ecrire(fichier, contenu):
    provisoire = fichier.with_suffix(".tmp")
    with open(os.open(provisoire, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "wb") as f:
        f.write(contenu)
    provisoire.replace(fichier)


def nom(texte):
    return x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, texte[:64])])


def en_pem(cle):
    return cle.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())


def base(sujet, emetteur, publique, autorite, jours):
    return (x509.CertificateBuilder().subject_name(sujet).issuer_name(emetteur).public_key(publique)
            .serial_number(x509.random_serial_number())
            .not_valid_before(maintenant() - UN_JOUR).not_valid_after(maintenant() + jours * UN_JOUR)
            .add_extension(x509.SubjectKeyIdentifier.from_public_key(publique), False)
            .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(autorite), False))


def usages(**permis):
    tous = ("digital_signature", "content_commitment", "key_encipherment", "data_encipherment", "key_agreement",
            "key_cert_sign", "crl_sign", "encipher_only", "decipher_only")
    return x509.KeyUsage(**{u: permis.get(u, False) for u in tous})


def creer_autorite(fichier):
    cle = ec.generate_private_key(ec.SECP256R1())
    qui = nom("HOME PC " + platform.node())
    limites = [x509.IPAddress(ipaddress.ip_network(r)) for r in RESEAUX] + [x509.DNSName("homepc.invalid")]
    certificat = (base(qui, qui, cle.public_key(), cle.public_key(), 3650)
                  .add_extension(x509.BasicConstraints(ca=True, path_length=0), True)
                  .add_extension(usages(key_cert_sign=True, crl_sign=True), True)
                  .add_extension(x509.NameConstraints(limites, None), True)
                  .sign(cle, hashes.SHA256()))
    ecrire(fichier, en_pem(cle) + certificat.public_bytes(serialization.Encoding.PEM))
    return cle, certificat


def lire(fichier):
    contenu = fichier.read_bytes()
    return serialization.load_pem_private_key(contenu, None), x509.load_pem_x509_certificate(contenu)


def autorite(dossier):
    fichier = dossier / "autorite.pem"
    try:
        cle, certificat = lire(fichier)
        if certificat.not_valid_after_utc > maintenant() + 30 * UN_JOUR:
            return cle, certificat
    except (OSError, ValueError):
        pass
    dossier.mkdir(exist_ok=True)
    return creer_autorite(fichier)


def preparer(dossier, ip):
    """Rend (fichier du certificat de ce PC, certificat public de l'autorité). Refait si l'adresse a changé."""
    cle_a, cert_a = autorite(dossier)
    fichier = dossier / "certificat.pem"
    adresse = ipaddress.ip_address(ip)
    try:
        _, c = lire(fichier)
        valable = (c.not_valid_after_utc > maintenant() + 30 * UN_JOUR
                   and adresse in c.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.IPAddress))
        c.verify_directly_issued_by(cert_a)
    except Exception:  # absent, abîmé ou d'une autre autorité : on le refait
        valable = False
    if not valable:
        cle = ec.generate_private_key(ec.SECP256R1())
        adresses = [adresse] + [a for a in [ipaddress.ip_address("127.0.0.1")] if a != adresse]
        c = (base(nom("HOME PC"), cert_a.subject, cle.public_key(), cle_a.public_key(), 397)
             .add_extension(x509.BasicConstraints(ca=False, path_length=None), True)
             .add_extension(usages(digital_signature=True), True)
             .add_extension(x509.ExtendedKeyUsage([ExtendedKeyUsageOID.SERVER_AUTH]), False)
             .add_extension(x509.SubjectAlternativeName([x509.IPAddress(a) for a in adresses]), False)
             .sign(cle_a, hashes.SHA256()))
        ecrire(fichier, en_pem(cle) + c.public_bytes(serialization.Encoding.PEM))
    return fichier, cert_a.public_bytes(serialization.Encoding.DER)
