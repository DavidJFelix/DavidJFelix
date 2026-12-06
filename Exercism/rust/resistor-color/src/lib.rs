use int_enum::IntEnum;

#[repr(usize)]
#[derive(Clone, Copy, Debug, IntEnum, PartialEq, Eq)]
pub enum ResistorColor {
    Black = 0,
    Brown = 1,
    Red = 2,
    Orange = 3,
    Yellow = 4,
    Green = 5,
    Blue = 6,
    Violet = 7,
    Grey = 8,
    White = 9,
}

const ALL_COLORS: [ResistorColor; 10] = [
    ResistorColor::Black,
    ResistorColor::Brown,
    ResistorColor::Red,
    ResistorColor::Orange,
    ResistorColor::Yellow,
    ResistorColor::Green,
    ResistorColor::Blue,
    ResistorColor::Violet,
    ResistorColor::Grey,
    ResistorColor::White,
];

#[must_use]
pub fn color_to_value(color: ResistorColor) -> usize {
    color.into()
}

#[must_use]
pub fn value_to_color_string(value: usize) -> String {
    ResistorColor::try_from(value).map_or_else(
        |_| String::from("value out of range"),
        |color| format!("{color:?}"),
    )
}

#[must_use]
pub fn colors() -> Vec<ResistorColor> {
    ALL_COLORS.to_vec()
}
