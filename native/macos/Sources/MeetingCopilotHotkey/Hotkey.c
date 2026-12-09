#include "MeetingCopilotHotkey.h"
#include <Carbon/Carbon.h>
#include <CoreGraphics/CoreGraphics.h>
#include <dispatch/dispatch.h>
#include <signal.h>
#include <stdio.h>
#include <unistd.h>

static const UInt32 keys[] = { kVK_F1, kVK_F2, kVK_F3, kVK_F4, kVK_F5, kVK_F6,
  kVK_F7, kVK_F8, kVK_F9, kVK_F10, kVK_F11, kVK_F12 };
static UInt32 keycode;
static int armed = 1;
static int released = 0;

static void check_release(EventLoopTimerRef timer, void *data) {
  (void)timer; (void)data;
  if (!armed && released && !CGEventSourceKeyState(kCGEventSourceStateCombinedSessionState, (CGKeyCode)keycode)) {
    armed = 1;
    released = 0;
  }
}
static OSStatus handle(EventHandlerCallRef next, EventRef event, void *data) {
  (void)next; (void)data;
  EventHotKeyID id;
  if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, NULL,
                        sizeof(id), NULL, &id) != noErr || id.signature != 0x4D433238 || id.id != 1)
    return eventNotHandledErr;
  if (GetEventKind(event) == kEventHotKeyPressed && armed) {
    armed = 0;
    released = 0;
    if (write(STDOUT_FILENO, "press\n", 6) != 6) CFRunLoopStop(CFRunLoopGetMain());
  } else if (GetEventKind(event) == kEventHotKeyReleased && !armed) {
    released = 1;
    check_release(NULL, NULL);
  }
  return noErr;
}
int run_capture_hotkey(int function_key) {
  if (function_key < 1 || function_key > 12) return 64;
  signal(SIGPIPE, SIG_IGN);
  keycode = keys[function_key - 1];
  armed = !CGEventSourceKeyState(kCGEventSourceStateCombinedSessionState, (CGKeyCode)keycode);
  released = !armed;
  EventTypeSpec events[] = {{kEventClassKeyboard, kEventHotKeyPressed}, {kEventClassKeyboard, kEventHotKeyReleased}};
  EventHandlerRef listener = NULL;
  EventHotKeyRef hotkey = NULL;
  EventLoopTimerRef timer = NULL;
  EventHotKeyID id = {0x4D433238, 1};
  if (InstallEventHandler(GetApplicationEventTarget(), handle, 2, events, NULL, &listener) != noErr) return 70;
  if (RegisterEventHotKey(keycode, cmdKey | optionKey | shiftKey, id, GetApplicationEventTarget(), kEventHotKeyExclusive, &hotkey) != noErr) {
    RemoveEventHandler(listener);
    return 69;
  }
  if (InstallEventLoopTimer(GetMainEventLoop(), 0.01, 0.01, check_release, NULL, &timer) != noErr) {
    UnregisterEventHotKey(hotkey); RemoveEventHandler(listener); return 70;
  }
  dispatch_source_t input = dispatch_source_create(DISPATCH_SOURCE_TYPE_READ, STDIN_FILENO, 0, dispatch_get_global_queue(QOS_CLASS_DEFAULT, 0));
  if (!input) { RemoveEventLoopTimer(timer); UnregisterEventHotKey(hotkey); RemoveEventHandler(listener); return 70; }
  dispatch_source_set_event_handler(input, ^{ char byte; if (read(STDIN_FILENO, &byte, 1) <= 0) CFRunLoopStop(CFRunLoopGetMain()); });
  dispatch_resume(input);
  if (write(STDOUT_FILENO, "ready\n", 6) == 6) CFRunLoopRun();
  dispatch_source_cancel(input);
  RemoveEventLoopTimer(timer);
  UnregisterEventHotKey(hotkey);
  RemoveEventHandler(listener);
  return 0;
}
