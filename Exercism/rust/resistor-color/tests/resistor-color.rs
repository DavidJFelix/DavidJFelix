use resistor_color::{ResistorColor, color_to_value, colors, value_to_color_string};

#[test]
fn black() {
    assert_eq!(color_to_value(ResistorColor::Black), 0);
}

#[test]
fn orange() {
    assert_eq!(color_to_value(ResistorColor::Orange), 3);
}

#[test]
fn white() {
    assert_eq!(color_to_value(ResistorColor::White), 9);
}

#[test]
fn value_2_is_red() {
    assert_eq!(value_to_color_string(2), String::from("Red"));
}

#[test]
fn value_6_is_blue() {
    assert_eq!(value_to_color_string(6), String::from("Blue"));
}

#[test]
fn value_8_is_grey() {
    assert_eq!(value_to_color_string(8), String::from("Grey"));
}

#[test]
fn value_11_is_out_of_range() {
    assert_eq!(
        value_to_color_string(11),
        String::from("value out of range")
    );
}

#[test]
fn all_colors() {
    assert_eq!(
        colors(),
        vec![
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
        ]
    );
}
