// Landscape Logics for Windows (WinUI 3): Studio in the app's WebView2, plus the link to the native window: its menus and
// title bar (hostMenu.ts), its Home (homeBridge.ts), its Property Capture window (captureBridge.ts) and its inspector
// (inspectorBridge.ts). Platform services (dialogs, disk, HTTP, LiDAR, sign-in) go
// to C# through platform.ts.
import '@landscapelogics/studio/main';
import { installHostMenu } from './hostMenu';
import { installHomeBridge } from './homeBridge';
import { routeCaptureToWindow } from './captureBridge';
import { installInspectorBridge } from './inspectorBridge';

installHomeBridge();
routeCaptureToWindow();
installInspectorBridge();
installHostMenu();
