mod scene;
mod surface;

use std::sync::Arc;

use battleground_tree::drawing::{View, draw};
use battleground_tree::material::Material;
use battleground_tree::tree::Tree;
use bevy::camera_controller::free_camera::{FreeCamera, FreeCameraPlugin};
use bevy::light::NotShadowCaster;
use bevy::math::DVec3;
use bevy::pbr::{DistanceFog, FogFalloff};
use bevy::prelude::{
    App, AppExit, Assets, ButtonInput, Camera3d, ClearColor, Color, Commands, Component,
    DefaultPlugins, DirectionalLight, GlobalAmbientLight, Handle, KeyCode, Mesh, Mesh3d,
    MeshMaterial3d, Node, PluginGroup, PositionType, Query, Reflect, Res, ResMut, Resource,
    StandardMaterial, Startup, Text, Transform, Update, Vec3, Visibility, Window, WindowPlugin,
    With, default, error, px,
};
use bevy::tasks::futures::check_ready;
use bevy::tasks::{AsyncComputeTaskPool, Task};

const SKY: Color = Color::srgb(0.68, 0.78, 0.88);

// At 24, blocks are 25 cm up to 12 m away, then 50 cm up to 24 m, then 1 m up to 48 m.
const REACH: f64 = 24.0;

const REDRAW_DISTANCE_METERS: f32 = 0.5;

const HELP: &str = "W A S D to fly, E up, Q down, Shift for faster\n\
    Hold the right mouse button to look around\n\
    O shows the block outlines";

#[derive(Clone, Copy, Debug, Default, Component, Reflect)]
struct BlockOutlines;

#[derive(Clone, Copy, Debug, Default, Component, Reflect)]
struct StatusText;

#[derive(Clone, Debug, Default, Resource, Reflect)]
struct SceneMeshes {
    dirt: Handle<Mesh>,
    stone: Handle<Mesh>,
    outlines: Handle<Mesh>,
}

type Cameras<'world, 'state> = Query<'world, 'state, &'static Transform, With<Camera3d>>;

type StatusTexts<'world, 'state> = Query<'world, 'state, &'static mut Text, With<StatusText>>;

struct Redrawn {
    dirt: Mesh,
    stone: Mesh,
    outlines: Mesh,
    triangle_count: usize,
}

fn main() -> AppExit {
    App::new()
        .add_plugins(DefaultPlugins.set(WindowPlugin {
            primary_window: Some(Window {
                title: "Battleground tree".into(),
                ..default()
            }),
            ..default()
        }))
        .add_plugins(FreeCameraPlugin)
        .register_type::<BlockOutlines>()
        .register_type::<StatusText>()
        .register_type::<SceneMeshes>()
        .insert_resource(ClearColor(SKY))
        .insert_resource(GlobalAmbientLight {
            brightness: 450.0,
            ..default()
        })
        .init_resource::<SceneMeshes>()
        .add_systems(Startup, setup)
        .add_systems(
            Update,
            (redraw_near_the_camera(scene::build()), toggle_outlines),
        )
        .run()
}

fn setup(
    mut commands: Commands<'_, '_>,
    mut meshes: ResMut<'_, Assets<Mesh>>,
    mut materials: ResMut<'_, Assets<StandardMaterial>>,
) {
    let mut empty = || meshes.add(surface::outline_mesh(&[]));
    let scene_meshes = SceneMeshes {
        dirt: empty(),
        stone: empty(),
        outlines: empty(),
    };
    commands.spawn((
        Mesh3d(scene_meshes.dirt.clone()),
        MeshMaterial3d(materials.add(StandardMaterial {
            base_color: Color::srgb(0.47, 0.34, 0.22),
            perceptual_roughness: 1.0,
            reflectance: 0.1,
            ..default()
        })),
    ));
    commands.spawn((
        Mesh3d(scene_meshes.stone.clone()),
        MeshMaterial3d(materials.add(StandardMaterial {
            base_color: Color::srgb(0.62, 0.64, 0.66),
            perceptual_roughness: 0.45,
            ..default()
        })),
    ));
    commands.spawn((
        Mesh3d(scene_meshes.outlines.clone()),
        MeshMaterial3d(materials.add(StandardMaterial {
            base_color: Color::srgb(0.05, 0.07, 0.12),
            unlit: true,
            ..default()
        })),
        Visibility::Hidden,
        NotShadowCaster,
        BlockOutlines,
    ));
    commands.insert_resource(scene_meshes);
    commands.spawn((
        Camera3d::default(),
        Transform::from_xyz(22.0, 11.5, 3.0).looking_at(Vec3::new(12.0, 9.5, 14.0), Vec3::Y),
        FreeCamera::default(),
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

// A drawing takes longer than a frame, so it runs on another thread.
fn redraw_near_the_camera(
    tree: Tree,
) -> impl FnMut(Cameras<'_, '_>, Res<'_, SceneMeshes>, ResMut<'_, Assets<Mesh>>, StatusTexts<'_, '_>)
{
    let tree = Arc::new(tree);
    let mut drawn_from: Option<Vec3> = None;
    let mut running: Option<Task<Option<Redrawn>>> = None;
    move |cameras, scene_meshes, mut meshes, mut texts| {
        if let Some(task) = &mut running {
            let Some(finished) = check_ready(task) else {
                return;
            };
            running = None;
            if let Some(redrawn) = finished {
                for mut text in &mut texts {
                    text.0 = format!("{HELP}\n{} triangles", redrawn.triangle_count);
                }
                show(redrawn, &scene_meshes, &mut meshes);
            }
        }
        let Ok(eye) = cameras.single().map(|camera| camera.translation) else {
            return;
        };
        if drawn_from.is_none_or(|from| from.distance(eye) >= REDRAW_DISTANCE_METERS) {
            drawn_from = Some(eye);
            let tree = Arc::clone(&tree);
            running = Some(AsyncComputeTaskPool::get().spawn(async move { redraw(&tree, eye) }));
        }
    }
}

fn redraw(tree: &Tree, eye: Vec3) -> Option<Redrawn> {
    let view = View {
        eye: DVec3::from(eye).to_array(),
        smallest: scene::LEVELS.smallest,
        reach: REACH,
    };
    match draw(tree, &view) {
        Ok(drawing) => Some(Redrawn {
            dirt: surface::surface_mesh(&drawing, Material::Dirt),
            stone: surface::surface_mesh(&drawing, Material::SmoothStone),
            outlines: surface::outline_mesh(&drawing.blocks),
            triangle_count: drawing.triangles.len(),
        }),
        Err(problem) => {
            error!("cannot draw the tree: {problem}");
            None
        }
    }
}

fn show(redrawn: Redrawn, scene_meshes: &SceneMeshes, meshes: &mut Assets<Mesh>) {
    for (handle, mesh) in [
        (&scene_meshes.dirt, redrawn.dirt),
        (&scene_meshes.stone, redrawn.stone),
        (&scene_meshes.outlines, redrawn.outlines),
    ] {
        if let Err(problem) = meshes.insert(handle.id(), mesh) {
            error!("cannot show the new surface: {problem}");
        }
    }
}

fn toggle_outlines(
    keys: Res<'_, ButtonInput<KeyCode>>,
    mut outlines: Query<'_, '_, &mut Visibility, With<BlockOutlines>>,
) {
    if keys.into_inner().just_pressed(KeyCode::KeyO) {
        for mut visibility in &mut outlines {
            visibility.toggle_inherited_hidden();
        }
    }
}
