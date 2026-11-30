import * as Network from 'expo-network';

/** Best-effort connectivity: when the OS cannot tell, assume online and let the request decide. */
export async function isOnline(): Promise<boolean> {
  try {
    const state = await Network.getNetworkStateAsync();
    if (state.isConnected === false) return false;
    if (state.isInternetReachable === false) return false;
    return true;
  } catch {
    return true;
  }
}

export function subscribeNetwork(listener: (online: boolean, cellular: boolean) => void): () => void {
  try {
    const sub = Network.addNetworkStateListener((state) => {
      const online = state.isConnected !== false && state.isInternetReachable !== false;
      listener(online, state.type === Network.NetworkStateType.CELLULAR);
    });
    return () => sub.remove();
  } catch {
    return () => undefined;
  }
}
