type RemoteCameraPublication = {
  source: string;
  kind: string;
  isDesired: boolean;
  isSubscribed: boolean;
  isEnabled: boolean;
  setEnabled: (enabled: boolean) => void;
};

export function createCallCameraDelivery() {
  const visibility = new Map<string, boolean>();

  return {
    set(peerId: string, visible: boolean) {
      if (visibility.get(peerId) === visible) return false;
      visibility.set(peerId, visible);
      return true;
    },
    retain(peers: ReadonlySet<string>) {
      for (const peerId of visibility.keys()) {
        if (!peers.has(peerId)) visibility.delete(peerId);
      }
    },
    apply(peerId: string, publication: RemoteCameraPublication) {
      if (publication.source !== 'camera' || publication.kind !== 'video'
        || !publication.isDesired || !publication.isSubscribed) return;
      const visible = visibility.get(peerId);
      if (visible !== undefined && publication.isEnabled !== visible) publication.setEnabled(visible);
    },
  };
}
