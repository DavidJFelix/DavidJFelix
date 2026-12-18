### fix(ravrun): let visitors type in the number fields of the plan form

The plan length and weekly mileage fields of the plan form changed while the visitor typed. Typing
16 over a selected plan length gave 46, and an emptied field filled itself again at once.

Now each field keeps the typed text while it has focus. The plan follows each number that the field
accepts as it is. The plan length accepts a whole number from 4 to 52, and the weekly mileage
accepts a number of 1 or more. When the visitor leaves the field or presses Enter, the field shows
the value that the plan uses. An empty field then gives the default, and a number out of range gives
the nearest number that the plan allows.
