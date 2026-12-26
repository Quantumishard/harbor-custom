#include <android/data_space.h>
#include <android/native_window_jni.h>
#include <jni.h>

// Read the tag on the current producer surface, including EGL fallback.
// Android does not expose the physical panel state here.
JNIEXPORT jstring JNICALL
Java_app_harbor_PhoneHdr_transfer(JNIEnv *env, jobject self, jobject surface)
{
    ANativeWindow *window = ANativeWindow_fromSurface(env, surface);
    if (!window)
        return NULL;

    int32_t space = ANativeWindow_getBuffersDataSpace(window);
    ANativeWindow_release(window);
    if (space < 0)
        return NULL;

    const char *label;
    switch (space & ADATASPACE_TRANSFER_MASK) {
    case ADATASPACE_TRANSFER_ST2084: label = "HDR · PQ"; break;
    case ADATASPACE_TRANSFER_HLG: label = "HDR · HLG"; break;
    case ADATASPACE_TRANSFER_UNSPECIFIED:
        // The default untagged Android window is sRGB.
        if (space != ADATASPACE_UNKNOWN)
            return NULL;
        // fall through
    case ADATASPACE_TRANSFER_SRGB:
    case ADATASPACE_TRANSFER_SMPTE_170M:
    case ADATASPACE_TRANSFER_GAMMA2_2:
    case ADATASPACE_TRANSFER_GAMMA2_6:
    case ADATASPACE_TRANSFER_GAMMA2_8:
        label = "SDR";
        break;
    default: return NULL;
    }
    return (*env)->NewStringUTF(env, label);
}
