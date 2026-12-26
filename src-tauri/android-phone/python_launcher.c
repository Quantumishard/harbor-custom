// Runs a Python zip application with the interpreter packaged in the app.
// Android only starts programs from the folder it unpacked the app's libraries into.
#include <Python.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <unistd.h>

static PyStatus add_path(PyConfig *config, const char *path) {
    wchar_t *wide = Py_DecodeLocale(path, NULL);
    if (!wide) return PyStatus_NoMemory();
    PyStatus status = PyWideStringList_Append(&config->module_search_paths, wide);
    PyMem_RawFree(wide);
    return status;
}

int main(int argc, char **argv) {
    char folder[PATH_MAX], path[PATH_MAX + 64];
    ssize_t length = readlink("/proc/self/exe", folder, sizeof folder - 1);
    const char *home = getenv("HARBOR_PYTHON_HOME");
    if (length <= 0 || !home || argc < 2) return 2;
    folder[length] = 0;
    char *slash = strrchr(folder, '/');
    if (!slash) return 2;
    *slash = 0;

    PyPreConfig preconfig;
    PyPreConfig_InitIsolatedConfig(&preconfig);
    preconfig.utf8_mode = 1;
    PyStatus status = Py_PreInitialize(&preconfig);
    if (PyStatus_Exception(status)) Py_ExitStatusException(status);

    PyConfig config;
    PyConfig_InitIsolatedConfig(&config);
    config.site_import = 0;
    config.write_bytecode = 1;
    config.module_search_paths_set = 1;
    status = PyConfig_SetBytesArgv(&config, argc, argv);
    if (PyStatus_Exception(status)) Py_ExitStatusException(status);
    // The unpacked copy keeps compiled modules, so later runs start much faster.
    struct stat info;
    snprintf(path, sizeof path, "%s/stdlib", home);
    if (stat(path, &info) == 0) {
        status = add_path(&config, path);
        if (PyStatus_Exception(status)) Py_ExitStatusException(status);
    }
    snprintf(path, sizeof path, "%s/libharbor_pystdlib.so", folder);
    status = add_path(&config, path);
    if (PyStatus_Exception(status)) Py_ExitStatusException(status);
    status = Py_InitializeFromConfig(&config);
    PyConfig_Clear(&config);
    if (PyStatus_Exception(status)) Py_ExitStatusException(status);

    PyObject *native = PyUnicode_DecodeFSDefault(folder);
    if (!native || PySys_SetObject("harbor_native", native) < 0) return 2;
    Py_DECREF(native);
    int result = PyRun_SimpleString("import harbor_boot\nharbor_boot.main()\n");
    return Py_FinalizeEx() < 0 || result ? 1 : 0;
}
