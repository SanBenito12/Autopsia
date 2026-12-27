import React from 'react';
import { Camera, useCameraDevice } from 'react-native-vision-camera';
export function ScanScreen() {
  const device = useCameraDevice('back');
  return <Camera device={device!} isActive style={{ flex: 1 }} />;
}
