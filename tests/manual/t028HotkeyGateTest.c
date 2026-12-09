#include <Carbon/Carbon.h>
#include <CoreGraphics/CoreGraphics.h>
#include <unistd.h>
#include <assert.h>
#include <string.h>

static int down = 0, presses = 0;
static bool test_key_state(CGEventSourceStateID source, CGKeyCode key) {
  (void)source; (void)key; return down != 0;
}
static ssize_t test_write(int fd, const void *buffer, size_t length) {
  if (fd == STDOUT_FILENO && length == 6 && memcmp(buffer, "press\n", 6) == 0) presses++;
  return (ssize_t)length;
}
#define CGEventSourceKeyState test_key_state
#define write test_write
#include "../../native/macos/Sources/MeetingCopilotHotkey/Hotkey.c"
#undef write
#undef CGEventSourceKeyState

static void inject(UInt32 kind) {
  EventRef event = NULL;
  EventHotKeyID id = {0x4D433238, 1};
  assert(CreateEvent(NULL, kEventClassKeyboard, kind, 0, 0, &event) == noErr);
  assert(SetEventParameter(event, kEventParamDirectObject, typeEventHotKeyID, sizeof(id), &id) == noErr);
  assert(handle(NULL, event, NULL) == noErr);
  ReleaseEvent(event);
}
int main(void) {
  keycode = kVK_F8; armed = 1; released = 0;
  down = 1; inject(kEventHotKeyPressed); inject(kEventHotKeyPressed);
  assert(presses == 1 && !armed);
  inject(kEventHotKeyReleased); check_release(NULL, NULL);
  inject(kEventHotKeyPressed); assert(presses == 1 && !armed);
  down = 0; check_release(NULL, NULL); assert(armed);
  down = 1; inject(kEventHotKeyPressed); assert(presses == 2);
  down = 0; inject(kEventHotKeyReleased); assert(armed);
  down = 1; inject(kEventHotKeyPressed); assert(presses == 3);
  down = 0; check_release(NULL, NULL); assert(!armed);
  inject(kEventHotKeyReleased); assert(armed);
  return 0;
}
