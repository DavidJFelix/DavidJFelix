use std::num::ParseIntError;

use rpn_calculator::{CalculatorInput, evaluate};

fn calculator_input(expression: &str) -> Result<Vec<CalculatorInput>, ParseIntError> {
    expression
        .split_whitespace()
        .map(|token| match token {
            "+" => Ok(CalculatorInput::Add),
            "-" => Ok(CalculatorInput::Subtract),
            "*" => Ok(CalculatorInput::Multiply),
            "/" => Ok(CalculatorInput::Divide),
            number => number.parse().map(CalculatorInput::Value),
        })
        .collect()
}

fn evaluate_expression(expression: &str) -> Result<Option<i32>, ParseIntError> {
    calculator_input(expression).map(|input| evaluate(&input))
}

#[test]
fn empty_input_returns_none() {
    assert_eq!(evaluate_expression(""), Ok(None));
}

#[test]
fn simple_value() {
    assert_eq!(evaluate_expression("10"), Ok(Some(10)));
}

#[test]
fn simple_addition() {
    assert_eq!(evaluate_expression("2 2 +"), Ok(Some(4)));
}

#[test]
fn simple_subtraction() {
    assert_eq!(evaluate_expression("7 11 -"), Ok(Some(-4)));
}

#[test]
fn simple_multiplication() {
    assert_eq!(evaluate_expression("6 9 *"), Ok(Some(54)));
}

#[test]
fn simple_division() {
    assert_eq!(evaluate_expression("57 19 /"), Ok(Some(3)));
}

#[test]
fn complex_operation() {
    assert_eq!(evaluate_expression("4 8 + 7 5 - /"), Ok(Some(6)));
}

#[test]
fn too_few_operands_returns_none() {
    assert_eq!(evaluate_expression("2 +"), Ok(None));
}

#[test]
fn too_many_operands_returns_none() {
    assert_eq!(evaluate_expression("2 2"), Ok(None));
}

#[test]
fn zero_operands_returns_none() {
    assert_eq!(evaluate_expression("+"), Ok(None));
}

#[test]
fn intermediate_error_returns_none() {
    assert_eq!(evaluate_expression("+ 2 2 *"), Ok(None));
}

#[test]
fn division_by_zero_returns_none() {
    assert_eq!(evaluate_expression("1 0 /"), Ok(None));
}

#[test]
fn overflow_returns_none() {
    assert_eq!(evaluate_expression("2147483647 1 +"), Ok(None));
}
