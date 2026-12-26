use crate::discord_gateway::{ConnectError, Gateway};
use discord_social_rpc::ActivityStatus;
use jni::{
    objects::{JObject, JString},
    sys::jint,
    JNIEnv,
};
use std::cell::RefCell;

// PhoneDiscord serializes all JNI calls on one worker.
thread_local! {
    static CLIENT: RefCell<Option<Gateway>> = const { RefCell::new(None) };
}

#[no_mangle]
pub extern "system" fn Java_app_harbor_PhoneDiscord_gateway(
    mut env: JNIEnv,
    _: JObject,
    operation: jint,
    input: JString,
) -> jint {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let Ok(raw) = env.get_string(&input) else {
            return 0;
        };
        let text: String = raw.into();
        CLIENT.with_borrow_mut(|slot| {
            if operation == 0 || operation == 1 {
                if let Some(old) = slot.take() {
                    old.close();
                }
                if operation == 0 {
                    return 1;
                }
                match Gateway::connect(&text) {
                    Ok(client) => *slot = Some(client),
                    Err(ConnectError::TokenRefused) => return -1,
                    Err(ConnectError::Network) => return -2,
                    Err(ConnectError::Other) => return 0,
                }
            }
            let Some(client) = slot else { return 0 };
            if operation == 2 {
                let card = match text.as_str() {
                    "" => None,
                    json => match serde_json::from_str(json) {
                        Ok(value) => Some(value),
                        Err(_) => return 0,
                    },
                };
                if !client.show(card.as_ref()) {
                    return 0;
                }
            }
            match client.status() {
                ActivityStatus::Ok => 1,
                ActivityStatus::Disconnected => 2,
                _ => 0,
            }
        })
    }))
    .unwrap_or(0)
}
