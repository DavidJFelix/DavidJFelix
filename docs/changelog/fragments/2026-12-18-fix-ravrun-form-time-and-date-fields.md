### fix(ravrun): let visitors edit the time and date fields and pick a suggested plan length

Three faults of the plan form are fixed:

- Typing in the middle of "Goal time" or "Recent race time" moved the caret to the end after one
  character. Typing 59 after the 4 of 4:30:00 gave 45:30:009. Now it gives 459:30:00.
- Deleting one part of "Race date" put the default date in the field at once, so the visitor could
  not type a new part. Now the field keeps the other parts while it has focus, and a full date goes
  into the plan at once. When the visitor leaves the field, an empty date or a date with a part
  missing gives the default date.
- A click on a "Use N weeks" button was lost when the plan length field held text that the plan did
  not use yet, for example an empty field or 60. Now the click sets the plan length.
