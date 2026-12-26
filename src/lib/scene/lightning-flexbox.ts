import { plugin } from "@plextv/react-lightning-plugin-flexbox";

// Plex's FlexRoot reads a module-wide manager. Creating a plugin per canvas
// replaces it, and calling init twice resets the Yoga nodes under a parked
// canvas. Element IDs are global and the plugin removes each on destroy.
const flexbox = plugin({ useWebWorker: false });
let ready: Promise<void> | undefined;

export const lightningFlexbox: typeof flexbox = {
  ...flexbox,
  init(renderer, reconciler) {
    if (!ready) {
      ready = flexbox.init!(renderer, reconciler).catch((error) => {
        ready = undefined;
        throw error;
      });
    }
    return ready;
  },
};

// Only descendants of a FlexRoot participate in Yoga. Attaching the plugin
// to every positioned scene node creates unused layout nodes and listeners.
const flexStyles = new WeakSet<object>();
const participants = new WeakSet<object>();

export function yogaStyle<T extends object>(style: T) {
  flexStyles.add(style);
  return style;
}

export const sceneFlexbox: typeof lightningFlexbox = {
  ...lightningFlexbox,
  onCreateInstance(instance, props, fiber) {
    if (!props.style || !flexStyles.has(props.style)) return;
    participants.add(instance);
    lightningFlexbox.onCreateInstance?.(instance, props, fiber);
  },
  transformProps(instance, props) {
    if (!participants.has(instance)) return props;
    return lightningFlexbox.transformProps!(instance, props);
  },
};
