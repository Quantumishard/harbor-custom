"""Start a Python zip application inside the Android app. See python_launcher.c."""
import importlib.machinery
import importlib.util
import os
import sys


class NativeModules:
    """Android only unpacks files named lib*.so, so compiled modules ship under other names."""

    @staticmethod
    def find_spec(name, path=None, target=None):
        file = os.path.join(sys.harbor_native, "libharbor_py_" + name + ".so")
        if not os.path.exists(file):
            return None
        loader = importlib.machinery.ExtensionFileLoader(name, file)
        return importlib.util.spec_from_file_location(name, file, loader=loader)


sys.meta_path.append(NativeModules)


def unpack(archive, folder):
    import shutil
    import tempfile
    import zipfile

    if os.path.isdir(folder):
        return
    temporary = tempfile.mkdtemp(prefix=".unpack-", dir=os.path.dirname(folder))
    try:
        with zipfile.ZipFile(archive) as source:
            source.extractall(temporary)
        try:
            os.rename(temporary, folder)
        except OSError:
            # Another extraction finished first.
            if not os.path.isdir(folder):
                raise
    finally:
        shutil.rmtree(temporary, ignore_errors=True)


def certificates(file):
    """OpenSSL cannot read Android's certificate folder by name, so give it one file."""
    if not os.path.exists(file):
        for folder in ("/apex/com.android.conscrypt/cacerts", "/system/etc/security/cacerts"):
            try:
                names = sorted(os.listdir(folder))
            except OSError:
                continue
            if names:
                break
        else:
            return
        temporary = file + "." + str(os.getpid())
        with open(temporary, "wb") as output:
            for name in names:
                with open(os.path.join(folder, name), "rb") as source:
                    output.write(source.read() + b"\n")
        os.replace(temporary, file)
    os.environ["SSL_CERT_FILE"] = file


def main():
    import hashlib
    import runpy
    import shutil

    home = os.environ["HARBOR_PYTHON_HOME"]
    os.makedirs(home, exist_ok=True)
    unpack(os.path.join(sys.harbor_native, "libharbor_pystdlib.so"), os.path.join(home, "stdlib"))
    certificates(os.path.join(home, "cacert.pem"))
    with open(sys.argv[1], "rb") as source:
        name = "app-" + hashlib.file_digest(source, "sha256").hexdigest()[:24]
    folder = os.path.join(home, name)
    if not os.path.isdir(folder):
        unpack(sys.argv[1], folder)
        # The bundled copy and one newer release are kept.
        apps = [os.path.join(home, entry) for entry in os.listdir(home) if entry.startswith("app-")]
        for old in sorted(apps, key=os.path.getmtime)[:-2]:
            shutil.rmtree(old, ignore_errors=True)
    os.utime(folder)
    sys.argv = sys.argv[1:]
    sys.path.insert(0, folder)
    runpy.run_path(os.path.join(folder, "__main__.py"), run_name="__main__")
