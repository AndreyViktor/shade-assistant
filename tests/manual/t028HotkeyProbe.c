#include <Carbon/Carbon.h>
#include <CoreGraphics/CoreGraphics.h>
#include <stdio.h>

/* Injects Carbon hot-key notifications into this process only; it does not
   synthesize physical keyboard input or establish WindowServer delivery. */
static int armed = 1, captures = 0, releases = 0;
static OSStatus handler(EventHandlerCallRef next, EventRef event, void *data) {
  (void)next; (void)data;
  EventHotKeyID id;
  if (GetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID,
                        NULL, sizeof(id), NULL, &id) != noErr || id.signature != 'T028' || id.id != 1)
    return eventNotHandledErr;
  if (GetEventKind(event) == kEventHotKeyPressed && armed) { armed = 0; captures++; }
  if (GetEventKind(event) == kEventHotKeyReleased) { armed = 1; releases++; }
  return noErr;
}
static OSStatus inject(UInt32 kind) {
  EventRef event = NULL;
  EventHotKeyID id = { 'T028', 1 };
  OSStatus status = CreateEvent(NULL, kEventClassKeyboard, kind, 0, 0, &event);
  if (status == noErr) status = SetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, sizeof(id), &id);
  if (status == noErr) status = SendEventToEventTarget(event, GetApplicationEventTarget());
  if (event) ReleaseEvent(event);
  return status;
}
int main(void) {
  EventTypeSpec events[] = {{kEventClassKeyboard, kEventHotKeyPressed}, {kEventClassKeyboard, kEventHotKeyReleased}};
  EventHandlerRef listener = NULL;
  EventHotKeyRef first = NULL, second = NULL;
  EventHotKeyID id = { 'T028', 1 }, other = { 'T028', 2 };
  OSStatus installed = InstallEventHandler(GetApplicationEventTarget(), handler, 2, events, NULL, &listener);
  OSStatus registered = RegisterEventHotKey(kVK_F8, cmdKey | optionKey | shiftKey, id, GetApplicationEventTarget(), 0, &first);
  OSStatus conflict = RegisterEventHotKey(kVK_F8, cmdKey | optionKey | shiftKey, other, GetApplicationEventTarget(), 0, &second);
  OSStatus a = inject(kEventHotKeyPressed), b = inject(kEventHotKeyPressed);
  OSStatus c = inject(kEventHotKeyReleased), d = inject(kEventHotKeyPressed), e = inject(kEventHotKeyReleased);
  printf("handler=%d registration=%d duplicate=%d injected=%d,%d,%d,%d,%d captures=%d releases=%d listen=%d post=%d\n", (int)installed, (int)registered, (int)conflict, (int)a, (int)b, (int)c, (int)d, (int)e, captures, releases, CGPreflightListenEventAccess(), CGPreflightPostEventAccess());
  if (second) UnregisterEventHotKey(second);
  if (first) UnregisterEventHotKey(first);
  if (listener) RemoveEventHandler(listener);
  return installed == noErr && registered == noErr && conflict != noErr && a == noErr && b == noErr && c == noErr && d == noErr && e == noErr && captures == 2 && releases == 2 ? 0 : 1;
}
