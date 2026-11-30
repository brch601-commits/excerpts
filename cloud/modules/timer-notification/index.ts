import { requireOptionalNativeModule } from 'expo';

interface TimerNotificationNative {
  show(id: number, title: string, text: string, whenMillis: number, countDown: boolean): void;
  dismiss(id: number): void;
  isAvailable(): boolean;
}

/** Android-only local Expo module (see android/…/TimerNotificationModule.kt). Null elsewhere. */
const TimerNotification = requireOptionalNativeModule<TimerNotificationNative>('TimerNotification');

export default TimerNotification;
