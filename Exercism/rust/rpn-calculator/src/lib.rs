#[derive(Debug)]
pub enum CalculatorInput {
    Add,
    Subtract,
    Multiply,
    Divide,
    Value(i32),
}

// None if the expression has too few or too many operands, or if an operation overflows or
// divides by zero.
#[must_use]
pub fn evaluate(inputs: &[CalculatorInput]) -> Option<i32> {
    let stack = inputs.iter().try_fold(Vec::new(), |mut stack, input| {
        let value = match input {
            CalculatorInput::Value(value) => *value,
            CalculatorInput::Add => apply(&mut stack, i32::checked_add)?,
            CalculatorInput::Subtract => apply(&mut stack, i32::checked_sub)?,
            CalculatorInput::Multiply => apply(&mut stack, i32::checked_mul)?,
            CalculatorInput::Divide => apply(&mut stack, i32::checked_div)?,
        };
        stack.push(value);
        Some(stack)
    })?;
    match stack.as_slice() {
        [result] => Some(*result),
        _ => None,
    }
}

fn apply(stack: &mut Vec<i32>, operation: fn(i32, i32) -> Option<i32>) -> Option<i32> {
    let right = stack.pop()?;
    let left = stack.pop()?;
    operation(left, right)
}
