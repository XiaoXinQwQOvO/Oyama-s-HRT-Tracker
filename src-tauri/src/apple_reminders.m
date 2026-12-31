#import <Foundation/Foundation.h>
#import <UserNotifications/UserNotifications.h>
#import <TargetConditionals.h>
#include <string.h>

// iOS 和 macOS 共用同一份系统通知排程。
@interface DoseReminderDelegate : NSObject <UNUserNotificationCenterDelegate>
@end

@implementation DoseReminderDelegate
- (void)userNotificationCenter:(UNUserNotificationCenter *)center
       willPresentNotification:(UNNotification *)notification
         withCompletionHandler:(void (^)(UNNotificationPresentationOptions))completion {
    if (@available(macOS 11.0, iOS 14.0, *)) {
        completion(UNNotificationPresentationOptionBanner | UNNotificationPresentationOptionSound);
    } else {
        completion(UNNotificationPresentationOptionAlert | UNNotificationPresentationOptionSound);
    }
}
@end

void HRTAttachReminders(void) {
    static DoseReminderDelegate *delegate;
    if (@available(macOS 10.14, iOS 10.0, *)) {
        delegate = [DoseReminderDelegate new];
        UNUserNotificationCenter.currentNotificationCenter.delegate = delegate;
    }
}

typedef void (^ReminderReply)(NSString *);

static void replaceReminders(UNUserNotificationCenter *center, NSDictionary *request, ReminderReply reply) {
    // 以原定时刻标识通知，保留未变的请求，只删除已服用或移出计划的时刻。
    [center getPendingNotificationRequestsWithCompletionHandler:^(NSArray<UNNotificationRequest *> *pending) {
        NSMutableDictionary *wanted = [NSMutableDictionary dictionary];
        for (NSDictionary *entry in request[@"entries"]) {
            if ([entry[@"at"] doubleValue] <= NSDate.date.timeIntervalSince1970) continue;
            wanted[[@"dose-" stringByAppendingString:[entry[@"at"] stringValue]]] = entry;
        }
        NSMutableArray *removed = [NSMutableArray array];
        for (UNNotificationRequest *old in pending) {
            if (![old.identifier hasPrefix:@"dose-"]) continue;
            NSDictionary *entry = wanted[old.identifier];
            if (!entry) [removed addObject:old.identifier];
            else if ([old.content.title isEqual:request[@"title"]] && [old.content.body isEqual:entry[@"body"]])
                [wanted removeObjectForKey:old.identifier];
        }
        if (removed.count) [center removePendingNotificationRequestsWithIdentifiers:removed];
        NSCalendar *utc = [[NSCalendar alloc] initWithCalendarIdentifier:NSCalendarIdentifierGregorian];
        utc.timeZone = [NSTimeZone timeZoneForSecondsFromGMT:0];
        dispatch_group_t group = dispatch_group_create();
        __block BOOL failed = NO;
        for (NSString *identifier in wanted) {
            NSDictionary *entry = wanted[identifier];
            UNMutableNotificationContent *content = [UNMutableNotificationContent new];
            content.title = request[@"title"];
            content.body = entry[@"body"];
            content.sound = UNNotificationSound.defaultSound;
            NSDate *date = [NSDate dateWithTimeIntervalSince1970:[entry[@"at"] doubleValue]];
            NSDateComponents *at = [utc components:NSCalendarUnitYear | NSCalendarUnitMonth | NSCalendarUnitDay |
                NSCalendarUnitHour | NSCalendarUnitMinute | NSCalendarUnitSecond fromDate:date];
            at.calendar = utc;
            at.timeZone = utc.timeZone;
            UNCalendarNotificationTrigger *trigger =
                [UNCalendarNotificationTrigger triggerWithDateMatchingComponents:at repeats:NO];
            UNNotificationRequest *notice = [UNNotificationRequest requestWithIdentifier:identifier
                content:content trigger:trigger];
            dispatch_group_enter(group);
            [center addNotificationRequest:notice withCompletionHandler:^(NSError *error) {
                if (error) @synchronized (wanted) { failed = YES; }
                dispatch_group_leave(group);
            }];
        }
        dispatch_group_notify(group, dispatch_get_main_queue(), ^{ reply(failed ? @"failed" : @"ok"); });
    }];
}

void HRTUpdateReminders(NSDictionary *request, ReminderReply reply) {
    UNUserNotificationCenter *center = UNUserNotificationCenter.currentNotificationCenter;
    NSString *action = request[@"action"];
    if ([action isEqualToString:@"request"]) {
        [center requestAuthorizationWithOptions:UNAuthorizationOptionAlert | UNAuthorizationOptionSound
            completionHandler:^(BOOL granted, NSError *error) {
                reply(error ? @"failed" : granted ? @"ok" : @"blocked");
            }];
    } else if ([action isEqualToString:@"clear"]) {
        [center removeAllPendingNotificationRequests];
        [center removeAllDeliveredNotifications];
        reply(@"ok");
    } else {
        [center getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
            if (settings.authorizationStatus == UNAuthorizationStatusDenied ||
                settings.authorizationStatus == UNAuthorizationStatusNotDetermined) {
                [center removeAllPendingNotificationRequests];
                reply(@"blocked");
                return;
            }
            replaceReminders(center, request, reply);
        }];
    }
}

#if TARGET_OS_OSX
// Rust 在后台线程等待，通知中心的主线程回调仍能执行。
int HRTDesktopReminders(const char *json) {
    @autoreleasepool {
        if (@available(macOS 10.14, *)) {
            NSData *data = [NSData dataWithBytes:json length:strlen(json)];
            NSDictionary *request = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
            dispatch_semaphore_t done = dispatch_semaphore_create(0);
            __block int result;
            HRTUpdateReminders(request, ^(NSString *status) {
                result = [status isEqual:@"ok"] ? 0 : [status isEqual:@"blocked"] ? 1 : 2;
                dispatch_semaphore_signal(done);
            });
            dispatch_semaphore_wait(done, DISPATCH_TIME_FOREVER);
            return result;
        }
        return 2;
    }
}
#endif
