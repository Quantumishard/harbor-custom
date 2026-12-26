// All mpv and GPU state belongs to a single session and its render thread.
// The D3D11 device stays alive until libmpv and the encoder have released it.
#define NOMINMAX
#include "nvEncodeAPI.h"
#include <cmath>
#include <cstring>
#include <d3d11.h>
#include <d3dcompiler.h>
#include <mpv/client.h>
#include <mpv/render_d3d11.h>
#include <string>
#include <vector>
#include <windows.h>
#include <wrl/client.h>
using Microsoft::WRL::ComPtr;

struct Job {
    unsigned width, height, num, den, bitrate, vendor, hdr, direct, shortSegments;
    double seek;
    const char *url;
    const char *const *options;
    void *ctx;
    bool (*write)(void *, const void *, size_t);
    int (*control)(void *, mpv_handle *, int, int);
};
#define check(x)                                                                                   \
    do {                                                                                           \
        if ((x) != 0)                                                                              \
            throw __LINE__;                                                                        \
    } while (0)
constexpr int depth = 6;
struct Slot {
    ComPtr<ID3D11Texture2D> tex;
    ComPtr<ID3D11UnorderedAccessView> y, uv;
    ComPtr<ID3D11Texture2D> stage;
    NV_ENC_REGISTERED_PTR registered;
    NV_ENC_OUTPUT_PTR out;
    NV_ENC_INPUT_PTR mapped;
};
struct Renderer {
    const Job &job;
    HMODULE dll = nullptr;
    NV_ENCODE_API_FUNCTION_LIST api = {NV_ENCODE_API_FUNCTION_LIST_VER};
    void *enc = nullptr;
    Slot slots[depth]{};
    unsigned w, h;
    std::vector<unsigned char> buffer;
    explicit Renderer(const Job &cfg) : job(cfg), w(cfg.width), h(cfg.height) {}
    ~Renderer() {
        if (enc) {
            for (auto &s : slots) {
                if (s.mapped)
                    api.nvEncUnmapInputResource(enc, s.mapped);
                if (s.out)
                    api.nvEncDestroyBitstreamBuffer(enc, s.out);
                if (s.registered)
                    api.nvEncUnregisterResource(enc, s.registered);
            }
            api.nvEncDestroyEncoder(enc);
        }
        if (dll)
            FreeLibrary(dll);
    }
    ComPtr<ID3D11Device> dev;
    ComPtr<ID3D11DeviceContext> ctx;
    ComPtr<ID3D11Texture2D> rgb;
    ComPtr<ID3D11ShaderResourceView> srv;
    ComPtr<ID3D11ComputeShader> cs;
    void init() {
        ComPtr<IDXGIAdapter1> gpu;
        if (job.vendor) {
            ComPtr<IDXGIFactory1> factory;
            check(CreateDXGIFactory1(IID_PPV_ARGS(&factory)));
            for (UINT i = 0;; i++) {
                check(factory->EnumAdapters1(i, gpu.ReleaseAndGetAddressOf()));
                DXGI_ADAPTER_DESC1 info{};
                check(gpu->GetDesc1(&info));
                if (info.VendorId == job.vendor && !(info.Flags & DXGI_ADAPTER_FLAG_SOFTWARE))
                    break;
            }
        }
        check(D3D11CreateDevice(gpu.Get(), gpu ? D3D_DRIVER_TYPE_UNKNOWN : D3D_DRIVER_TYPE_HARDWARE,
                                nullptr, D3D11_CREATE_DEVICE_VIDEO_SUPPORT, nullptr, 0,
                                D3D11_SDK_VERSION, &dev, nullptr, &ctx));
        D3D11_TEXTURE2D_DESC desc = {};
        desc.Width = w;
        desc.Height = h;
        desc.MipLevels = desc.ArraySize = desc.SampleDesc.Count = 1;
        desc.Format = DXGI_FORMAT_R16G16B16A16_FLOAT;
        desc.BindFlags = D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET;
        check(dev->CreateTexture2D(&desc, nullptr, &rgb));
        check(dev->CreateShaderResourceView(rgb.Get(), nullptr, &srv));
        const char *shader = R"(
        Texture2D<float4> RGB: register(t0);
        RWTexture2D<uint> Y: register(u0);
        RWTexture2D<uint2> UV: register(u1);
        [numthreads(8,8,1)]
        void main(uint3 tid:SV_DispatchThreadID) {
            float2 sum = 0;
            [unroll] for (uint i=0; i<4; ++i) {
                uint2 p=tid.xy*2+uint2(i&1,i>>1);
                float3 c=saturate(RGB[p].rgb);
                #ifdef HDR
                float l=dot(c,float3(.2627,.678,.0593));
                sum+=(c.br-l)/float2(1.8814,1.4746);
                #else
                float l=dot(c,float3(.2126,.7152,.0722));
                sum+=(c.br-l)/float2(1.8556,1.5748);
                #endif
                Y[p]=(uint)round(64+876*l)<<6;
            }
            UV[tid.xy]=(uint2)round(512+224*sum)<<6;
        }
    )";
        ComPtr<ID3DBlob> code, err;
        D3D_SHADER_MACRO macros[] = {{"HDR", "1"}, {}};
        auto r = D3DCompile(shader, strlen(shader), nullptr, job.hdr ? macros : nullptr, nullptr,
                            "main", "cs_5_0", 0, 0, &code, &err);

        check(r);
        check(dev->CreateComputeShader(code->GetBufferPointer(), code->GetBufferSize(), nullptr,
                                       &cs));
        if (job.direct)
            initEncoder();
        else
            buffer.resize(size_t(w) * h * 3);
        initSurfaces(desc);
    }
    void initEncoder() {
        dll = LoadLibraryExW(L"nvEncodeAPI64.dll", nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
        auto create =
            (decltype(&NvEncodeAPICreateInstance))GetProcAddress(dll, "NvEncodeAPICreateInstance");
        if (!create)
            throw __LINE__;
        check(create(&api));
        NV_ENC_OPEN_ENCODE_SESSION_EX_PARAMS s = {NV_ENC_OPEN_ENCODE_SESSION_EX_PARAMS_VER};
        s.apiVersion = NVENCAPI_VERSION;
        s.deviceType = NV_ENC_DEVICE_TYPE_DIRECTX;
        s.device = dev.Get();
        check(api.nvEncOpenEncodeSessionEx(&s, &enc));
        NV_ENC_INITIALIZE_PARAMS p = {NV_ENC_INITIALIZE_PARAMS_VER};
        p.encodeGUID = NV_ENC_CODEC_HEVC_GUID;
        p.presetGUID = NV_ENC_PRESET_P4_GUID;
        p.tuningInfo = NV_ENC_TUNING_INFO_HIGH_QUALITY;
        p.encodeWidth = p.darWidth = w;
        p.encodeHeight = p.darHeight = h;
        p.frameRateNum = job.num;
        p.frameRateDen = job.den;
        p.enablePTD = 1;
        NV_ENC_PRESET_CONFIG preset = {NV_ENC_PRESET_CONFIG_VER, 0, {NV_ENC_CONFIG_VER}};
        check(api.nvEncGetEncodePresetConfigEx(enc, p.encodeGUID, p.presetGUID, p.tuningInfo,
                                               &preset));
        auto &c = preset.presetCfg;
        p.encodeConfig = &c;
        c.profileGUID = NV_ENC_HEVC_PROFILE_MAIN10_GUID;
        double fps = double(job.num) / job.den;
        c.gopLength = UINT(job.shortSegments ? std::ceil(fps / 2) : std::round(fps));
        c.frameIntervalP = 1;
        auto &rcp = c.rcParams;
        rcp.rateControlMode = NV_ENC_PARAMS_RC_VBR;
        rcp.averageBitRate = job.bitrate;
        rcp.maxBitRate = rcp.averageBitRate * 3 / 2;
        rcp.vbvBufferSize = rcp.averageBitRate * 2;
        auto &he = c.encodeCodecConfig.hevcConfig;
        he.chromaFormatIDC = 1;
        he.inputBitDepth = he.outputBitDepth = NV_ENC_BIT_DEPTH_10;
        he.idrPeriod = c.gopLength;
        he.outputAUD = 1;
        he.repeatSPSPPS = 1;
        auto &v = he.hevcVUIParameters;
        v.videoSignalTypePresentFlag = 1;
        v.videoFormat = static_cast<NV_ENC_VUI_VIDEO_FORMAT>(5);
        v.colourDescriptionPresentFlag = 1;
        v.colourPrimaries = NV_ENC_VUI_COLOR_PRIMARIES_BT2020;
        v.transferCharacteristics = NV_ENC_VUI_TRANSFER_CHARACTERISTIC_SMPTE2084;
        v.colourMatrix = NV_ENC_VUI_MATRIX_COEFFS_BT2020_NCL;
        check(api.nvEncInitializeEncoder(enc, &p));
    }
    void initSurfaces(D3D11_TEXTURE2D_DESC desc) {
        desc.Format = DXGI_FORMAT_P010;
        desc.BindFlags = D3D11_BIND_UNORDERED_ACCESS;
        for (auto &slot : slots) {
            check(dev->CreateTexture2D(&desc, nullptr, &slot.tex));
            D3D11_UNORDERED_ACCESS_VIEW_DESC u = {};
            u.ViewDimension = D3D11_UAV_DIMENSION_TEXTURE2D;
            u.Format = DXGI_FORMAT_R16_UINT;
            check(dev->CreateUnorderedAccessView(slot.tex.Get(), &u, &slot.y));
            u.Format = DXGI_FORMAT_R16G16_UINT;
            check(dev->CreateUnorderedAccessView(slot.tex.Get(), &u, &slot.uv));
            if (!job.direct) {
                auto staging = desc;
                staging.Usage = D3D11_USAGE_STAGING;
                staging.BindFlags = 0;
                staging.CPUAccessFlags = D3D11_CPU_ACCESS_READ;
                check(dev->CreateTexture2D(&staging, nullptr, &slot.stage));
                continue;
            }
            NV_ENC_REGISTER_RESOURCE res = {NV_ENC_REGISTER_RESOURCE_VER};
            res.resourceType = NV_ENC_INPUT_RESOURCE_TYPE_DIRECTX;
            res.resourceToRegister = slot.tex.Get();
            res.width = w;
            res.height = h;
            res.bufferFormat = NV_ENC_BUFFER_FORMAT_YUV420_10BIT;
            check(api.nvEncRegisterResource(enc, &res));
            slot.registered = res.registeredResource;
            NV_ENC_CREATE_BITSTREAM_BUFFER buf = {NV_ENC_CREATE_BITSTREAM_BUFFER_VER};
            check(api.nvEncCreateBitstreamBuffer(enc, &buf));
            slot.out = buf.bitstreamBuffer;
        }
    }
    void submit(int index) {
        auto &s = slots[index % depth];
        ctx->ClearState();
        ctx->CSSetShader(cs.Get(), nullptr, 0);
        ctx->CSSetShaderResources(0, 1, srv.GetAddressOf());
        ID3D11UnorderedAccessView *planes[] = {s.y.Get(), s.uv.Get()};
        ctx->CSSetUnorderedAccessViews(0, 2, planes, nullptr);
        ctx->Dispatch((w + 15) / 16, (h + 15) / 16, 1);
        ctx->ClearState();
        if (!job.direct) {
            ctx->CopyResource(s.stage.Get(), s.tex.Get());
            return;
        }
        NV_ENC_MAP_INPUT_RESOURCE map = {NV_ENC_MAP_INPUT_RESOURCE_VER};
        map.registeredResource = s.registered;
        check(api.nvEncMapInputResource(enc, &map));
        s.mapped = map.mappedResource;
        NV_ENC_PIC_PARAMS pic = {NV_ENC_PIC_PARAMS_VER};
        pic.inputBuffer = s.mapped;
        pic.inputWidth = w;
        pic.inputHeight = h;
        pic.inputTimeStamp = index;
        pic.outputBitstream = s.out;
        pic.bufferFmt = map.mappedBufferFmt;
        pic.pictureStruct = NV_ENC_PIC_STRUCT_FRAME;
        auto status = api.nvEncEncodePicture(enc, &pic);
        if (status != NV_ENC_ERR_NEED_MORE_INPUT)
            check(status);
    }
    void drain(int index) {
        auto &s = slots[index % depth];
        if (!job.direct) {
            D3D11_MAPPED_SUBRESOURCE map{};
            check(ctx->Map(s.stage.Get(), 0, D3D11_MAP_READ, 0, &map));
            for (unsigned i = 0; i < h * 3 / 2; i++)
                memcpy(buffer.data() + i * w * 2,
                       static_cast<unsigned char *>(map.pData) + map.RowPitch * i, w * 2);
            ctx->Unmap(s.stage.Get(), 0);
            if (!job.write(job.ctx, buffer.data(), buffer.size()))
                throw 0;
            return;
        }
        NV_ENC_LOCK_BITSTREAM lock = {NV_ENC_LOCK_BITSTREAM_VER};
        lock.outputBitstream = s.out;
        check(api.nvEncLockBitstream(enc, &lock));
        bool written = job.write(job.ctx, lock.bitstreamBufferPtr, lock.bitstreamSizeInBytes);
        check(api.nvEncUnlockBitstream(enc, s.out));
        check(api.nvEncUnmapInputResource(enc, s.mapped));
        s.mapped = nullptr;
        if (!written)
            throw 0;
    }

    void flush() {
        if (!enc)
            return;
        NV_ENC_PIC_PARAMS eos = {NV_ENC_PIC_PARAMS_VER};
        eos.encodePicFlags = NV_ENC_PIC_FLAG_EOS;
        check(api.nvEncEncodePicture(enc, &eos));
    }
};


// Local playback uses the HDR-patched player. Only the casting processor needs
// the newer D3D11 API. Keep handles and callbacks within the DLL that created them.
struct ProcessorApi {
    static HMODULE module() {
        static HMODULE dll = [] {
            wchar_t path[32768];
            const auto len = GetModuleFileNameW(nullptr, path, 32768);
            if (!len || len >= 32768)
                throw __LINE__;
            std::wstring file(path, len);
            file.resize(file.find_last_of(L"\\/") + 1);
            file += L"harbor-processor-mpv.dll";
            auto handle = LoadLibraryExW(file.c_str(), nullptr,
                                         LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
            if (!handle)
                throw __LINE__;
            return handle;
        }();
        return dll;
    }

    template <typename T> static T resolve(const char *name) {
        auto address = GetProcAddress(module(), name);
        if (!address)
            throw __LINE__;
        static_assert(sizeof(T) == sizeof(address));
        T fn;
        std::memcpy(&fn, &address, sizeof(fn));
        return fn;
    }
#define LOAD(name) decltype(&::name) name = resolve<decltype(&::name)>(#name)
    LOAD(mpv_client_api_version);
    LOAD(mpv_command_async);
    LOAD(mpv_create);
    LOAD(mpv_get_property_async);
    LOAD(mpv_initialize);
    LOAD(mpv_render_context_create);
    LOAD(mpv_render_context_free);
    LOAD(mpv_render_context_get_info);
    LOAD(mpv_render_context_render);
    LOAD(mpv_render_context_set_update_callback);
    LOAD(mpv_render_context_update);
    LOAD(mpv_set_option_string);
    LOAD(mpv_set_property_async);
    LOAD(mpv_set_wakeup_callback);
    LOAD(mpv_terminate_destroy);
    LOAD(mpv_wait_event);

#undef LOAD
};

static const ProcessorApi &processor_api() {
    static const ProcessorApi api;
    return api;
}

// Only called while Playback owns a live handle on the render thread.
extern "C" int harbor_processor_command(mpv_handle *ctx, uint64_t id, const char **args) noexcept {
    return processor_api().mpv_command_async(ctx, id, args);
}

struct Playback {
    HANDLE ready = CreateEvent(nullptr, FALSE, FALSE, nullptr);
    mpv_handle *m = processor_api().mpv_create();
    mpv_render_context *renderer = nullptr;
    static void wake(void *e) { SetEvent(static_cast<HANDLE>(e)); }
    ~Playback() {
        if (renderer)
            processor_api().mpv_render_context_free(renderer);
        if (m)
            processor_api().mpv_terminate_destroy(m);
        if (ready)
            CloseHandle(ready);
    }
    void run(const Job &job, Renderer &gpu) {
        if (!ready || !m || processor_api().mpv_client_api_version() < 0x20007)
            throw __LINE__;
        for (auto p = job.options; *p; p += 2)
            check(processor_api().mpv_set_option_string(m, p[0], p[1]));
        check(processor_api().mpv_initialize(m));
        processor_api().mpv_set_wakeup_callback(m, wake, ready);
        mpv_d3d11_init_params d = {gpu.dev.Get()};
        int yes = 1, no = 0;
        mpv_render_param params[] = {
            {MPV_RENDER_PARAM_API_TYPE, (void *)MPV_RENDER_API_TYPE_D3D11},
            {MPV_RENDER_PARAM_D3D11_INIT_PARAMS, &d},
            {MPV_RENDER_PARAM_RENDERER, (void *)MPV_RENDER_RENDERER_GPU_NEXT},
            {MPV_RENDER_PARAM_ADVANCED_CONTROL, &yes},
            {}};
        check(processor_api().mpv_render_context_create(&renderer, m, params));
        processor_api().mpv_render_context_set_update_callback(renderer, wake, ready);
        mpv_d3d11_fbo target = {gpu.rgb.Get()};
        mpv_render_param render[] = {{MPV_RENDER_PARAM_D3D11_FBO, &target},
                                     {MPV_RENDER_PARAM_BLOCK_FOR_TARGET_TIME, &no},
                                     {}};
        const char *cmd[] = {"loadfile", job.url, nullptr};
        check(processor_api().mpv_command_async(m, 1, cmd));
        int n = 0, done = 0, sampled = 0, correction = 0;
        double previousDrift = 0;
        bool end = false, pending = false, paused = false;
        auto last = GetTickCount64();
        while (!end) {
            if (!job.write(job.ctx, nullptr, 0))
                return;
            // Never block the render loop on a paused TV. Service property
            // changes and mpv wakeups even at the receiver buffer limit.
            int limit = job.control(job.ctx, m, 0, 0);
            bool hold = n >= limit;
            if (hold != paused) {
                int value = hold;
                check(processor_api().mpv_set_property_async(m, 4, "pause", MPV_FORMAT_FLAG, &value));
                paused = hold;
            }
            if (paused)
                last = GetTickCount64();
            if (GetTickCount64() - last > 45000)
                throw __LINE__;
            if (WaitForSingleObject(ready, paused ? 20 : 100) == WAIT_TIMEOUT)
                continue;
            for (;;) {
                auto ev = processor_api().mpv_wait_event(m, 0);
                if (ev->event_id == MPV_EVENT_NONE)
                    break;
                if (ev->event_id == MPV_EVENT_END_FILE || ev->event_id == MPV_EVENT_SHUTDOWN)
                    end = true;
                if (ev->event_id == MPV_EVENT_COMMAND_REPLY && ev->reply_userdata == 5) {
                    job.control(job.ctx, m, 1, ev->error);
                    continue;
                }
                if (ev->event_id == MPV_EVENT_COMMAND_REPLY && ev->error < 0)
                    throw __LINE__;
                if (ev->event_id == MPV_EVENT_GET_PROPERTY_REPLY && pending) {
                    auto prop = static_cast<mpv_event_property *>(ev->data);
                    pending = false;
                    // At EOF mpv can invalidate video-pts before the last reply.
                    if (ev->error >= 0 && prop && prop->format == MPV_FORMAT_DOUBLE && prop->data) {
                        double pts = *static_cast<double *>(prop->data);
                        double idx = std::round((pts - job.seek) * job.num / job.den);
                        if (!std::isfinite(idx) || idx > sampled + 10. * job.num / job.den)
                            throw __LINE__;
                        // Async position samples jitter by one frame. Use them
                        // for sustained VFR drift, never to gate a new frame.
                        double drift = idx - sampled;
                        if (drift > 1 && previousDrift > 1)
                            correction = int(drift) - 1;
                        else if (drift < -1 && previousDrift < -1)
                            correction = -1;
                        previousDrift = correction ? 0 : drift;
                    }
                }
            }
            if (processor_api().mpv_render_context_update(renderer) & MPV_RENDER_UPDATE_FRAME) {
                mpv_render_frame_info info{};
                check(processor_api().mpv_render_context_get_info(renderer,
                                                  {MPV_RENDER_PARAM_NEXT_FRAME_INFO, &info}));
                if (!(info.flags & MPV_RENDER_FRAME_INFO_PRESENT))
                    continue;
                check(processor_api().mpv_render_context_render(renderer, render));
                if (info.flags & (MPV_RENDER_FRAME_INFO_REPEAT | MPV_RENDER_FRAME_INFO_REDRAW))
                    continue;
                last = GetTickCount64();
                for (int i = 0; i < 1 + correction; ++i) {
                    gpu.submit(n++);
                    if (n - done >= depth)
                        gpu.drain(done++);
                }
                correction = 0;
                if (!pending) {
                    pending = true;
                    sampled = n;
                    check(processor_api().mpv_get_property_async(m, 2, "video-pts", MPV_FORMAT_DOUBLE));
                }
            }
        }
        gpu.flush();
        while (done < n)
            gpu.drain(done++);
    }
};

extern "C" int harbor_render(const Job *job) noexcept {
    try {
        Renderer gpu(*job);
        gpu.init();
        processor_api();
        Playback mpv;
        mpv.run(*job, gpu);
        return 0;
    } catch (int line) {
        return line;
    } catch (...) {
        return -1;
    }
}
