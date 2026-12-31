@import UIKit;
@import WebKit;
@import QuartzCore;
@import AuthenticationServices;

static NSString *const Home = @"__ORIGIN__/";
extern void HRTAttachReminders(void);
extern void HRTUpdateReminders(NSDictionary *request, void (^reply)(NSString *));

@interface ReminderBridge : NSObject <WKScriptMessageHandlerWithReply>
@end

@implementation ReminderBridge
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message
        replyHandler:(void (^)(id, NSString *))reply {
    WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
    if (!message.frameInfo.isMainFrame || ![origin.protocol isEqualToString:@"https"] ||
            ![origin.host isEqualToString:[NSURL URLWithString:Home].host]) {
        reply(@"failed", nil);
        return;
    }
    HRTUpdateReminders(message.body, ^(NSString *status) {
        dispatch_async(dispatch_get_main_queue(), ^{ reply(status, nil); });
    });
}
@end

@interface FileExport : NSObject <WKScriptMessageHandler, UIDocumentPickerDelegate>
@property(nonatomic, weak) UIViewController *host;
@property(nonatomic, strong) NSURL *file;
@end

@implementation FileExport
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame) return;
    NSString *name = [message.body[@"name"] lastPathComponent];
    NSData *data = [[NSData alloc] initWithBase64EncodedString:message.body[@"data"] options:0];
    self.file = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:name]];
    [data writeToURL:self.file options:NSDataWritingAtomic | NSDataWritingFileProtectionComplete error:nil];
    if ([name.pathExtension.lowercaseString isEqualToString:@"png"]) {
        UIActivityViewController *share = [[UIActivityViewController alloc] initWithActivityItems:@[self.file]
            applicationActivities:nil];
        share.popoverPresentationController.sourceView = self.host.view;
        share.popoverPresentationController.sourceRect = CGRectMake(CGRectGetMidX(self.host.view.bounds),
            CGRectGetMidY(self.host.view.bounds), 1, 1);
        share.completionWithItemsHandler = ^(UIActivityType type, BOOL completed, NSArray *items, NSError *error) {
            [self removeExport];
        };
        [self.host presentViewController:share animated:YES completion:nil];
        return;
    }
    UIDocumentPickerViewController *picker =
        [[UIDocumentPickerViewController alloc] initForExportingURLs:@[self.file] asCopy:YES];
    picker.delegate = self;
    [self.host presentViewController:picker animated:YES completion:nil];
}
- (void)removeExport {
    [NSFileManager.defaultManager removeItemAtURL:self.file error:nil];
    self.file = nil;
}
- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)controller {
    [self removeExport];
}
- (void)documentPicker:(UIDocumentPickerViewController *)controller didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    [self removeExport];
}
@end

// 使用站点的 HTTPS 身份完成 WebAuthn，无需在未签名 IPA 中固定签名团队。
@interface PasskeySession : NSObject <WKScriptMessageHandlerWithReply, ASWebAuthenticationPresentationContextProviding>
@property(nonatomic, weak) UIViewController *host;
@property(nonatomic, strong) ASWebAuthenticationSession *session;
@end

@implementation PasskeySession
- (ASPresentationAnchor)presentationAnchorForWebAuthenticationSession:(ASWebAuthenticationSession *)session {
    return self.host.view.window;
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message
        replyHandler:(void (^)(id, NSString *))reply {
    WKSecurityOrigin *origin = message.frameInfo.securityOrigin;
    if (!message.frameInfo.isMainFrame || ![origin.protocol isEqualToString:@"https"] ||
            ![origin.host isEqualToString:[NSURL URLWithString:Home].host] || self.session) {
        reply(nil, @"passkey.unavailable");
        return;
    }
    NSString *state = NSUUID.UUID.UUIDString;
    NSDictionary *payload = @{@"state": state, @"request": message.body};
    NSData *json = [NSJSONSerialization dataWithJSONObject:payload options:0 error:NULL];
    NSURLComponents *url = [NSURLComponents componentsWithString:[Home stringByAppendingString:@"mobile-passkey.html"]];
    url.fragment = [[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding];
    __weak typeof(self) weakSelf = self;
    self.session = [[ASWebAuthenticationSession alloc] initWithURL:url.URL callbackURLScheme:@"quest-mtf-hrt"
        completionHandler:^(NSURL *callback, NSError *error) {
            weakSelf.session = nil;
            if (error) {
                if (error.code == ASWebAuthenticationSessionErrorCodeCanceledLogin) reply([NSNull null], nil);
                else reply(nil, error.localizedDescription);
                return;
            }
            NSString *fragment = [NSURLComponents componentsWithURL:callback resolvingAgainstBaseURL:NO].fragment;
            NSData *bytes = [fragment dataUsingEncoding:NSUTF8StringEncoding];
            NSDictionary *result = bytes ? [NSJSONSerialization JSONObjectWithData:bytes options:0 error:NULL] : nil;
            if (![callback.host isEqualToString:@"passkey"] || ![state isEqualToString:result[@"state"]]) {
                reply(nil, @"passkey.invalid_session");
                return;
            }
            reply(result[@"credential"], nil);
        }];
    self.session.presentationContextProvider = self;
    self.session.prefersEphemeralWebBrowserSession = YES;
    if (![self.session start]) {
        self.session = nil;
        reply(nil, @"passkey.unavailable");
    }
}
@end

@interface TrackerController : UIViewController <WKNavigationDelegate>
@property(nonatomic) BOOL darkPage;
@end

@interface PageAppearance : NSObject <WKScriptMessageHandler>
@property(nonatomic, weak) TrackerController *host;
@end

@implementation PageAppearance
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame) return;
    self.host.darkPage = [message.body[@"dark"] boolValue];
    [self.host setNeedsStatusBarAppearanceUpdate];
    unsigned int rgb = [message.body[@"rgb"] unsignedIntValue];
    self.host.view.backgroundColor = [UIColor colorWithRed:((rgb >> 16) & 255) / 255.0
        green:((rgb >> 8) & 255) / 255.0 blue:(rgb & 255) / 255.0 alpha:1];
}
@end

@interface TrackerController ()
@property(nonatomic, strong) WKWebView *web;
@end

@implementation TrackerController
- (UIStatusBarStyle)preferredStatusBarStyle {
    return self.darkPage ? UIStatusBarStyleLightContent : UIStatusBarStyleDarkContent;
}

- (void)traitCollectionDidChange:(UITraitCollection *)previous {
    [super traitCollectionDidChange:previous];
    if (self.traitCollection.userInterfaceStyle == previous.userInterfaceStyle) return;
    NSString *dark = self.traitCollection.userInterfaceStyle == UIUserInterfaceStyleDark ? @"true" : @"false";
    NSString *event = [NSString stringWithFormat:
        @"window.dispatchEvent(new CustomEvent('hrt:system-theme',{detail:%@}))", dark];
    [self.web evaluateJavaScript:event completionHandler:nil];
}

- (void)viewDidLoad {
    [super viewDidLoad];
    self.darkPage = self.traitCollection.userInterfaceStyle == UIUserInterfaceStyleDark;
    self.view.backgroundColor = UIColor.systemBackgroundColor;
    WKWebViewConfiguration *configuration = [WKWebViewConfiguration new];
    [configuration.userContentController addScriptMessageHandlerWithReply:[ReminderBridge new]
        contentWorld:WKContentWorld.pageWorld name:@"reminders"];
    PageAppearance *appearance = [PageAppearance new];
    appearance.host = self;
    [configuration.userContentController addScriptMessageHandler:appearance name:@"appearance"];
    PasskeySession *passkey = [PasskeySession new];
    passkey.host = self;
    [configuration.userContentController addScriptMessageHandlerWithReply:passkey
        contentWorld:WKContentWorld.pageWorld name:@"passkey"];
    FileExport *exporter = [FileExport new];
    exporter.host = self;
    [configuration.userContentController addScriptMessageHandler:exporter name:@"saveFile"];
    self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:configuration];
    self.web.navigationDelegate = self;
    self.web.opaque = NO;
    self.web.backgroundColor = UIColor.clearColor;
    self.web.scrollView.backgroundColor = UIColor.clearColor;
    self.web.allowsBackForwardNavigationGestures = YES;
    self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    self.web.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:self.web];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [self.web.topAnchor constraintEqualToAnchor:safe.topAnchor],
        [self.web.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
        [self.web.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [self.web.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]
    ]];
    [self loadInterface];
}

- (void)loadInterface {
    NSURL *url = [NSURL URLWithString:Home];
    NSURL *file = [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html"];
    NSData *html = [NSData dataWithContentsOfURL:file];
    NSURLResponse *response = [[NSHTTPURLResponse alloc] initWithURL:url statusCode:200 HTTPVersion:@"HTTP/1.1"
        headerFields:@{@"Content-Type": @"text/html; charset=utf-8", @"Cache-Control": @"no-store"}];
    [self.web loadSimulatedRequest:[NSURLRequest requestWithURL:url] response:response responseData:html];
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    [self loadInterface];
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
    if (action.targetFrame && !action.targetFrame.isMainFrame) {
        decision(WKNavigationActionPolicyAllow);
    } else if (action.navigationType == WKNavigationTypeReload) {
        decision(WKNavigationActionPolicyCancel);
        [self loadInterface];
    } else if (action.targetFrame && ([url.absoluteString isEqualToString:Home] ||
               [url.absoluteString hasPrefix:[Home stringByAppendingString:@"#"]])) {
        decision(WKNavigationActionPolicyAllow);
    } else {
        decision(WKNavigationActionPolicyCancel);
        if ([@[@"https", @"http", @"mailto"] containsObject:url.scheme]) {
            [UIApplication.sharedApplication openURL:url options:@{} completionHandler:nil];
        }
    }
}
@end

// 触控、滚动和转场期间向 ProMotion 请求屏幕上限，静止后释放刷新率请求。
@interface TrackerWindow : UIWindow
@property(nonatomic, strong) CADisplayLink *refresh;
@property(nonatomic) CFTimeInterval lastTouch;
@end

@implementation TrackerWindow
- (void)sendEvent:(UIEvent *)event {
    if (event.type == UIEventTypeTouches && self.windowScene.screen.maximumFramesPerSecond > 60) {
        self.lastTouch = CACurrentMediaTime();
        if (!self.refresh) {
            float maximum = self.windowScene.screen.maximumFramesPerSecond;
            self.refresh = [CADisplayLink displayLinkWithTarget:self selector:@selector(updateRefresh:)];
            self.refresh.preferredFrameRateRange = CAFrameRateRangeMake(60, maximum, maximum);
            [self.refresh addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
        }
    }
    [super sendEvent:event];
}

- (void)updateRefresh:(CADisplayLink *)link {
    TrackerController *controller = (TrackerController *)self.rootViewController;
    if (link.timestamp - self.lastTouch > 0.8 && !controller.web.scrollView.decelerating) {
        [link invalidate];
        self.refresh = nil;
    }
}
@end

@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end

@implementation SceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)options {
    self.window = [[TrackerWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = [TrackerController new];
    [self.window makeKeyAndVisible];
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation AppDelegate
- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)options {
    HRTAttachReminders();
    return YES;
}
@end

int main(int argc, char *argv[]) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass(AppDelegate.class));
    }
}
