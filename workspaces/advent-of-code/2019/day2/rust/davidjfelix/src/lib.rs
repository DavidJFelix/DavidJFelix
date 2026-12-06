#[derive(Debug, PartialEq, Eq)]
pub enum Operations {
    Add,
    Multiply,
    Exit,
}

/// Maps an Intcode opcode to its operation.
///
/// # Errors
///
/// Returns an error for an opcode that is not 1, 2, or 99.
pub const fn parse_opcode(opcode: u64) -> Result<Operations, &'static str> {
    match opcode {
        1 => Ok(Operations::Add),
        2 => Ok(Operations::Multiply),
        99 => Ok(Operations::Exit),
        _ => Err("unknown operation"),
    }
}

#[cfg(test)]
mod tests {
    use super::{Operations, parse_opcode};

    #[test]
    fn parse_opcode_maps_known_and_unknown_opcodes() {
        assert_eq!(parse_opcode(1), Ok(Operations::Add));
        assert_eq!(parse_opcode(2), Ok(Operations::Multiply));
        assert_eq!(parse_opcode(99), Ok(Operations::Exit));
        assert_eq!(parse_opcode(0), Err("unknown operation"));
        assert_eq!(parse_opcode(200), Err("unknown operation"));
        assert_eq!(parse_opcode(98), Err("unknown operation"));
        assert_eq!(parse_opcode(1_000_000), Err("unknown operation"));
    }
}
