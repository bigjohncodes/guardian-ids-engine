# GuardianIds: Universal Mobile Integration Guide

Because GuardianIds is built as a **Universal Embedded Verification Flow**, you can integrate it into any mobile framework in minutes using a secure WebView bridge.

## ⚛️ React Native Integration

Using `react-native-webview`:

```tsx
import React, { useRef } from 'react';
import { WebView } from 'react-native-webview';

export const VerificationScreen = () => {
  const webViewRef = useRef(null);

  const handleMessage = (event) => {
    const data = JSON.parse(event.nativeEvent.data);
    const { type, payload, signature } = data;

    switch (type) {
      case 'READY':
        console.log("SDK is ready");
        break;
      case 'SUCCESS':
        // 🔐 Security: Verify signature on your backend
        console.log("Verification Success:", payload.verificationId);
        // Navigate back to your app
        break;
      case 'ERROR':
        console.error("SDK Error:", payload.code);
        break;
      case 'CLOSE':
        // Handle user cancel
        break;
    }
  };

  return (
    <WebView
      ref={webViewRef}
      source={{ uri: 'https://verify.guardianids.com/start?token=YOUR_SESS_TOKEN' }}
      onMessage={handleMessage}
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      style={{ flex: 1 }}
    />
  );
};
```

## 💙 Flutter Integration

Using `webview_flutter`:

```dart
import 'package:webview_flutter/webview_flutter.dart';
import 'dart:convert';

class VerificationPage extends StatefulWidget {
  @override
  _VerificationPageState createState() => _VerificationPageState();
}

class _VerificationPageState extends State<VerificationPage> {
  late WebViewController _controller;

  @override
  Widget build(BuildContext context) {
    return WebView(
      initialUrl: 'https://verify.guardianids.com/start?token=YOUR_SESS_TOKEN',
      javascriptMode: JavascriptMode.unrestricted,
      onWebViewCreated: (controller) => _controller = controller,
      javascriptChannels: {
        JavascriptChannel(
          name: 'GuardianIdsBridge', // Set this in your SDK config if needed
          onMessageReceived: (message) {
            final data = json.decode(message.message);
            if (data['type'] == 'SUCCESS') {
               // Security: Handle signature + verificationId
               print('Success ID: ${data['payload']['verificationId']}');
            }
          },
        ),
      },
      // Important for Camera
      initialMediaPlaybackPolicy: AutoMediaPlaybackPolicy.always_allow,
    );
  }
}
```

## 🔐 Security Checklist
1. **Never** use your `CLIENT_SECRET` in the mobile app.
2. **Issue** a short-lived `sessionToken` from your backend first.
3. **Verify** the `signature` from the `SUCCESS` event on your server before granting user access.

---
Built with 🛡️ by GuardianIds Engine.
