use std::fs;

use chumsky::IterParser;
use chumsky::Parser;
use chumsky::error::Rich;
use chumsky::extra;
use chumsky::primitive::{any, choice};
use chumsky::text;
use eyre::{Result, WrapErr, eyre};

const INPUT_PATH: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../inputs/day1.txt");

#[derive(Clone, Debug, PartialEq, Eq)]
enum Token {
    ContainerId(String),
    Newline,
}

fn lexer<'src>() -> impl Parser<'src, &'src str, Vec<Token>, extra::Err<Rich<'src, char>>> {
    let container_id = any()
        .filter(|character: &char| !character.is_whitespace())
        .repeated()
        .at_least(1)
        .to_slice()
        .map(|id: &str| Token::ContainerId(id.to_owned()));
    let newline = text::newline().to(Token::Newline);
    choice((container_id, newline))
        .padded_by(text::inline_whitespace())
        .repeated()
        .collect()
}

fn main() -> Result<()> {
    let input = fs::read_to_string(INPUT_PATH).wrap_err_with(|| format!("read {INPUT_PATH}"))?;
    let tokens = lexer().parse(&input).into_result().map_err(|errors| {
        let messages: Vec<String> = errors.iter().map(ToString::to_string).collect();
        eyre!("parse {INPUT_PATH}: {}", messages.join("; "))
    })?;
    println!("{tokens:?}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use chumsky::Parser;
    use test_case::test_case;

    use super::{Token, lexer};

    fn id(text: &str) -> Token {
        Token::ContainerId(text.to_owned())
    }

    #[test_case("", &[]; "empty input")]
    #[test_case("abc", &[id("abc")]; "one container id")]
    #[test_case("007", &[id("007")]; "numeric id stays a string")]
    #[test_case("abc def", &[id("abc"), id("def")]; "ids split by a space")]
    #[test_case("  abc\t", &[id("abc")]; "inline whitespace around an id")]
    #[test_case("abc\ndef\n", &[id("abc"), Token::Newline, id("def"), Token::Newline]; "lf newlines")]
    #[test_case("abc\r\ndef", &[id("abc"), Token::Newline, id("def")]; "crlf newline")]
    #[test_case("\n\n", &[Token::Newline, Token::Newline]; "blank lines")]
    #[test_case(
        include_str!("../fixtures/placeholder.txt"),
        &[id("placeholder-a"), id("placeholder-b"), Token::Newline, id("placeholder-c"), Token::Newline];
        "placeholder fixture"
    )]
    fn lexer_tokenizes(input: &str, expected: &[Token]) {
        assert_eq!(
            lexer().parse(input).into_result(),
            Ok(expected.to_vec()),
            "tokens of {input:?}"
        );
    }
}
