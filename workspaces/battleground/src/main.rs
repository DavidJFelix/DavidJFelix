mod drawing;
mod scene;
mod surface;

use std::sync::Arc;

use bevy::camera::visibility::RenderLayers;
use bevy::camera_controller::free_camera::{FreeCamera, FreeCameraPlugin};
use bevy::pbr::{DistanceFog, FogFalloff};
use bevy::prelude::{
    App, AppExit, Assets, ButtonInput, Camera3d, ClearColor, Color, Commands, Component,
    DefaultPlugins, DetectChangesMut, DirectionalLight, GlobalAmbientLight, KeyCode, MouseButton,
    Node, PluginGroup, PositionType, Query, Reflect, Res, ResMut, StandardMaterial, Startup, Text,
    Transform, Update, Vec3, Visibility, Window, WindowPlugin, With, default, px,
};
use drawing::{DrawnSection, DrawnTree, DrawnTreePlugin, OUTLINE_LAYER};

const SKY: Color = Color::srgb(0.68, 0.78, 0.88);

const HELP: &str = "W A S D to fly, E up, Q down, Shift for faster\n\
    Hold the left mouse button to look around\n\
    O shows the block outlines";

#[derive(Clone, Copy, Debug, Default, Component, Reflect)]
struct StatusText;

fn main() -> AppExit {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Battleground".into(),
                // Only the web build reads this flag.
                fit_canvas_to_parent: true,
                ..default()
            }),
            ..default()
        }))
        .add_plugins((FreeCameraPlugin, DrawnTreePlugin))
        .register_type::<StatusText>()
        .insert_resource(ClearColor(SKY))
        .insert_resource(GlobalAmbientLight {
            brightness: 450.0,
            ..default()
        })
        .add_systems(Startup, setup)
        .add_systems(Update, (toggle_outlines, show_triangle_count))
        .run()
}

fn setup(mut commands: Commands<'_, '_>, mut materials: ResMut<'_, Assets<StandardMaterial>>) {
    commands.spawn(DrawnTree {
        tree: Arc::new(scene::build()),
        smallest: scene::LEVELS.smallest,
        dirt: materials.add(StandardMaterial {
            base_color: Color::srgb(0.47, 0.34, 0.22),
            perceptual_roughness: 1.0,
            reflectance: 0.1,
            ..default()
        }),
        stone: materials.add(StandardMaterial {
            base_color: Color::srgb(0.62, 0.64, 0.66),
            perceptual_roughness: 0.45,
            ..default()
        }),
        outlines: materials.add(StandardMaterial {
            base_color: Color::srgb(0.05, 0.07, 0.12),
            unlit: true,
            ..default()
        }),
    });
    commands.spawn((
        Camera3d::default(),
        Transform::from_xyz(22.0, 11.5, 3.0).looking_at(Vec3::new(12.0, 9.5, 14.0), Vec3::Y),
        FreeCamera {
            // A trackpad has no easy way to hold the right button.
            mouse_key_cursor_grab: MouseButton::Left,
            ..default()
        },
        RenderLayers::layer(0),
        DistanceFog {
            color: SKY,
            falloff: FogFalloff::from_visibility_squared(70.0),
            ..default()
        },
    ));
    commands.spawn((
        DirectionalLight {
            illuminance: 9_000.0,
            shadow_maps_enabled: true,
            ..default()
        },
        Transform::from_xyz(9.0, 14.0, -6.0).looking_at(Vec3::ZERO, Vec3::Y),
    ));
    commands.spawn((
        Text::new(HELP),
        Node {
            position_type: PositionType::Absolute,
            top: px(12),
            left: px(12),
            ..default()
        },
        StatusText,
    ));
}

fn toggle_outlines(
    keys: Res<'_, ButtonInput<KeyCode>>,
    mut cameras: Query<'_, '_, &mut RenderLayers, With<Camera3d>>,
) {
    if keys.into_inner().just_pressed(KeyCode::KeyO) {
        for mut layers in &mut cameras {
            *layers = layers.symmetric_difference(&RenderLayers::layer(OUTLINE_LAYER));
        }
    }
}

fn show_triangle_count(
    sections: Query<'_, '_, (&DrawnSection, &Visibility)>,
    mut texts: Query<'_, '_, &mut Text, With<StatusText>>,
) {
    let count: usize = sections
        .iter()
        .filter(|&(_, visibility)| visibility != Visibility::Hidden)
        .map(|(drawn, _)| drawn.triangle_count)
        .sum();
    for mut text in &mut texts {
        text.set_if_neq(Text(format!("{HELP}\n{count} triangles")));
    }
}
