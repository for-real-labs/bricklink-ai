import { crossedDragThreshold, mouseAction } from "../scene/mouseControls";
import { track } from "../analytics";
import { idsInRectangle } from "../scene/selection";
import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import * as THREE from "three";
import { importedMesh, setLDrawLibrary } from "../scene/ldrawGeometry";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildBrick, disposeObject, PLATE_HEIGHT } from "../scene/geometry";
import {
  canPlace,
  brickBounds,
  snap as snapValue,
  type Brick,
} from "../domain/model";
type ClientPoint = Pick<PointerEvent, "clientX" | "clientY">;

export interface ViewportHandle {
  frame: () => void;
  view: (view: "perspective" | "top" | "front") => void;
  image: () => string | undefined;
  zoom: (factor: number) => void;
  panToCursor: () => void;
  dropPart: (brick: Brick, point: ClientPoint) => void;
}
interface Props {
  bricks: Brick[];
  library?: string;
  selected: string[];
  draft: Brick | null;
  snap: boolean;
  gridSize: number;
  boxSelect: boolean;
  collision: boolean;
  grid: boolean;
  step: number;
  onSelect: (id: string | null, multiple: boolean) => void;
  onSelectBox: (ids: string[], additive: boolean) => void;
  onPlace: (brick: Brick, repeat?: boolean) => void;
  onError: (message: string) => void;
  onPickUp: (id: string) => void;
  onCancelPlacement: () => void;
}
export const Viewport = forwardRef<ViewportHandle, Props>(
  function Viewport(props, ref) {
    const container = useRef<HTMLDivElement>(null);
    const latest = useRef(props);
    latest.current = props;
    const engine = useRef<{
      scene: THREE.Scene;
      renderer: THREE.WebGLRenderer;
      camera: THREE.PerspectiveCamera;
      controls: OrbitControls;
      model: THREE.Group;
      grid: THREE.GridHelper;
      ghost: THREE.Group | null;
      candidate: Brick | null;
      ground: THREE.Mesh;
      rebuild: () => void;
      panToCursor: (point?: ClientPoint) => void;
      dropPart: ViewportHandle["dropPart"];
    } | null>(null);
    const [failed, setFailed] = useState(false);
    const [selectionRect, setSelectionRect] = useState<{
      left: number;
      top: number;
      width: number;
      height: number;
    } | null>(null);
    const [context, setContext] = useState<{
      x: number;
      y: number;
      brick?: string;
    } | null>(null);
    const contextCursor = useRef<ClientPoint>(null);
    const contextFirst = useRef<HTMLButtonElement>(null);
    useEffect(() => {
      if (context) contextFirst.current?.focus({ preventScroll: true });
    }, [context]);
    const frame = () => {
      const e = engine.current;
      if (!e) return;
      const box = new THREE.Box3().setFromObject(e.model);
      const center = box.isEmpty()
        ? new THREE.Vector3(0, 0, 0)
        : box.getCenter(new THREE.Vector3());
      const radius = box.isEmpty()
        ? 6
        : Math.max(box.getBoundingSphere(new THREE.Sphere()).radius, 4);
      const halfFov = Math.min(
        (e.camera.fov * Math.PI) / 360,
        Math.atan(Math.tan((e.camera.fov * Math.PI) / 360) * e.camera.aspect),
      );
      const distance = (radius / Math.sin(halfFov)) * 1.1;
      e.controls.target.copy(center);
      e.camera.position
        .copy(center)
        .add(
          new THREE.Vector3(1, 0.85, 1.25)
            .normalize()
            .multiplyScalar(Math.min(distance, 100)),
        );
      e.controls.update();
    };
    useImperativeHandle(ref, () => ({
      frame,
      panToCursor: () => engine.current?.panToCursor(),
      dropPart: (brick, point) => engine.current?.dropPart(brick, point),
      view: (view) => {
        const e = engine.current;
        if (!e) return;
        const distance = e.camera.position.distanceTo(e.controls.target);
        e.camera.position
          .copy(e.controls.target)
          .add(
            (view === "top"
              ? new THREE.Vector3(0.001, 1, 0)
              : view === "front"
                ? new THREE.Vector3(0, 0.08, 1)
                : new THREE.Vector3(1, 0.85, 1.25)
            )
              .normalize()
              .multiplyScalar(distance),
          );
        e.controls.update();
      },
      image: () => {
        const e = engine.current;
        if (!e) return;
        e.renderer.render(e.scene, e.camera);
        return e.renderer.domElement.toDataURL("image/png");
      },
      zoom: (factor) => {
        const e = engine.current;
        if (!e) return;
        e.camera.position
          .sub(e.controls.target)
          .multiplyScalar(factor)
          .add(e.controls.target);
        e.controls.update();
      },
    }));
    useEffect(() => {
      const el = container.current!;
      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: true,
          preserveDrawingBuffer: true,
        });
      } catch {
        setFailed(true);
        return;
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFShadowMap;
      renderer.setClearColor("#373737");
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.25;
      renderer.domElement.setAttribute("aria-label", "3D building workspace");
      renderer.domElement.setAttribute("role", "img");
      renderer.domElement.tabIndex = 0;
      el.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      scene.fog = new THREE.Fog("#373737", 65, 130);
      const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 250);
      camera.position.set(24, 23, 30);
      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.12;
      controls.minDistance = 3;
      controls.maxDistance = 100;
      controls.maxPolarAngle = Math.PI * 0.48;
      controls.target.set(1, 2, 0);

      scene.add(new THREE.HemisphereLight("#ffffff", "#adb6a0", 2.8));
      const sun = new THREE.DirectionalLight("#fff7e6", 3.5);
      sun.position.set(-15, 25, 15);
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.camera.left = -30;
      sun.shadow.camera.right = 30;
      sun.shadow.camera.top = 30;
      sun.shadow.camera.bottom = -30;
      sun.shadow.normalBias = 0.025;
      scene.add(sun);
      const fill = new THREE.DirectionalLight("#d5e8ff", 1);
      fill.position.set(10, 12, -15);
      scene.add(fill);
      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(500, 500),
        new THREE.MeshStandardMaterial({ color: "#202020", roughness: 1 }),
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.y = -0.035;
      ground.receiveShadow = true;
      scene.add(ground);
      const grid = new THREE.GridHelper(80, 80, "#626262", "#474747");
      grid.position.y = -0.02;
      scene.add(grid);
      const model = new THREE.Group();
      scene.add(model);
      const e = {
        scene,
        renderer,
        camera,
        controls,
        model,
        grid,
        ground,
        ghost: null as THREE.Group | null,
        candidate: null as Brick | null,
        rebuild: () => {},
        panToCursor: (_point?: ClientPoint) => {},
        dropPart: (_brick: Brick, _point: ClientPoint) => {},
      };
      let renderDirty = true;
      const changed = () => {
        renderDirty = true;
      };
      controls.addEventListener("change", changed);
      let revision = 0;
      let ghostRevision = 0;
      const movingIds = () =>
        latest.current.draft &&
        latest.current.bricks.some((b) => b.id === latest.current.draft!.id)
          ? latest.current.selected.includes(latest.current.draft.id)
            ? latest.current.selected
            : [latest.current.draft.id]
          : [];
      let previousIds = "";
      let lastCursor: ClientPoint | undefined;
      e.rebuild = () => {
        renderDirty = true;
        const currentRevision = ++revision;
        const ids = latest.current.bricks.map((b) => b.id).join(",");
        const shouldFrame = ids !== previousIds;
        previousIds = ids;
        let pending = latest.current.bricks.filter(
          (b) =>
            b.ldraw &&
            !b.hidden &&
            b.step <= latest.current.step &&
            !movingIds().includes(b.id),
        ).length;
        const loaded = () => {
          renderDirty = true;
          pending--;
          if (pending === 0 && shouldFrame) frame();
        };
        setLDrawLibrary(latest.current.library ?? "");
        for (const child of [...model.children]) {
          model.remove(child);
          disposeObject(child);
        }
        const p = latest.current;
        for (const brick of p.bricks)
          if (
            !brick.hidden &&
            brick.step <= p.step &&
            !movingIds().includes(brick.id)
          )
            if (brick.ldraw) {
              void importedMesh(brick, p.selected.includes(brick.id), false)
                .then((mesh) => {
                  if (engine.current !== e || revision !== currentRevision) {
                    disposeObject(mesh);
                    return;
                  }
                  model.add(mesh);
                  loaded();
                })
                .catch(() => {
                  if (engine.current !== e || revision !== currentRevision)
                    return;
                  model.add(buildBrick(brick, p.selected.includes(brick.id)));
                  loaded();
                  p.onError(
                    `Part ${brick.partId} preview unavailable. Its original LDraw data is preserved; a placeholder is shown.`,
                  );
                });
            } else model.add(buildBrick(brick, p.selected.includes(brick.id)));
        grid.visible = p.grid;
        ghostRevision++;
        if (e.ghost) {
          scene.remove(e.ghost);
          disposeObject(e.ghost);
          e.ghost = null;
        }
        e.candidate = null;
        if (p.draft && lastCursor) move(lastCursor);
      };
      engine.current = e;
      e.rebuild();
      const raycaster = new THREE.Raycaster(),
        pointer = new THREE.Vector2(),
        plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      function cast(event: ClientPoint) {
        const rect = el.getBoundingClientRect();
        pointer.set(
          ((event.clientX - rect.left) / rect.width) * 2 - 1,
          (-(event.clientY - rect.top) / rect.height) * 2 + 1,
        );
        camera.updateMatrixWorld();
        raycaster.setFromCamera(pointer, camera);
        return raycaster.intersectObjects(model.children, true);
      }
      function brickId(object: THREE.Object3D): string | undefined {
        let current: THREE.Object3D | null = object;
        while (current) {
          if (current.userData.brickId) return current.userData.brickId;
          current = current.parent;
        }
        return undefined;
      }
      function findPlacement(
        event: ClientPoint,
        draft: Brick,
        moving: Brick[],
      ) {
        const p = latest.current;
        const hits = cast(event);
        const hit = hits[0];
        const target = hit
          ? p.bricks.find((b) => b.id === brickId(hit.object))
          : undefined;
        const y = target ? brickBounds(target).maxY : 0;
        plane.constant = -y * PLATE_HEIGHT;
        const point = raycaster.ray.intersectPlane(plane, new THREE.Vector3());
        if (!point) return;
        const originals = moving.length ? moving : [draft];
        const bounds = originals.map(brickBounds);
        const minX = Math.min(...bounds.map((b) => b.x)),
          minY = Math.min(...bounds.map((b) => b.y)),
          minZ = Math.min(...bounds.map((b) => b.z));
        const width = Math.max(...bounds.map((b) => b.maxX)) - minX,
          depth = Math.max(...bounds.map((b) => b.maxZ)) - minZ;
        return {
          ...draft,
          x:
            snapValue(point.x - width / 2, p.snap, p.gridSize) + draft.x - minX,
          z:
            snapValue(point.z - depth / 2, p.snap, p.gridSize) + draft.z - minZ,
          y: y + draft.y - minY,
        };
      }
      function move(event: ClientPoint) {
        const p = latest.current;
        if (!p.draft) return;
        const moving = p.bricks.filter((b) => movingIds().includes(b.id));
        const originals = moving.length ? moving : [p.draft];
        const candidate = findPlacement(event, p.draft, moving);
        e.candidate = candidate ?? null;
        if (!candidate) return;
        if (e.ghost) {
          scene.remove(e.ghost);
          disposeObject(e.ghost);
        }
        const token = ++ghostRevision;
        e.ghost = new THREE.Group();
        scene.add(e.ghost);
        renderDirty = true;
        const ghost = e.ghost;
        for (const original of originals) {
          const item = {
            ...original,
            x: original.x + candidate.x - p.draft.x,
            y: original.y + candidate.y - p.draft.y,
            z: original.z + candidate.z - p.draft.z,
            ...(original.id === candidate.id
              ? { rotation: candidate.rotation }
              : {}),
          };
          const valid = canPlace(p.bricks, item, p.collision, movingIds());
          if (!item.ldraw) ghost.add(buildBrick(item, false, true, valid));
          else
            void importedMesh(item, false, true)
              .then((mesh) => {
                if (engine.current !== e || token !== ghostRevision) {
                  disposeObject(mesh);
                  return;
                }
                if (!valid)
                  mesh.traverse((child) => {
                    if (child instanceof THREE.Mesh) {
                      const materials = Array.isArray(child.material)
                        ? child.material
                        : [child.material];
                      for (const material of materials)
                        if ("color" in material)
                          (material as THREE.MeshStandardMaterial).color.set(
                            "#ef4444",
                          );
                    }
                  });
                ghost.add(mesh);
                renderDirty = true;
              })
              .catch(() => {
                if (token === ghostRevision) {
                  ghost.add(buildBrick(item, false, true, valid));
                  renderDirty = true;
                }
              });
        }
      }
      const canvas = renderer.domElement;
      const point = (event: ClientPoint) => ({
        x: event.clientX,
        y: event.clientY,
      });
      let press:
        | {
            event: PointerEvent;
            start: ReturnType<typeof point>;
            previous: ReturnType<typeof point>;
            dragged: boolean;
            space: boolean;
            brick?: string;
            box: boolean;
          }
        | undefined;
      let space = false,
        spaceUsed = false;
      e.panToCursor = (point = lastCursor) => {
        if (!point) return;
        const hit = cast(point)[0];
        const targetPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(
          camera.getWorldDirection(new THREE.Vector3()),
          controls.target,
        );
        const destination =
          hit?.point ??
          raycaster.ray.intersectPlane(targetPlane, new THREE.Vector3());
        if (!destination) return;
        camera.position.add(destination.clone().sub(controls.target));
        controls.target.copy(destination);
        controls.update();
      };
      const placeAt = (event: ClientPoint) => {
        move(event);
        if (!e.candidate) return;
        const p = latest.current;
        if (canPlace(p.bricks, e.candidate, p.collision, movingIds()))
          p.onPlace(e.candidate);
        else p.onError("That space is occupied. Try another position.");
      };
      e.dropPart = (brick, point) => {
        const p = latest.current;
        const candidate = findPlacement(point, brick, []);
        if (candidate && canPlace(p.bricks, candidate, p.collision))
          p.onPlace(candidate, false);
        else p.onError("That space is occupied. Try another position.");
      };
      const pointerDown = (event: PointerEvent) => {
        const touchBox =
          event.pointerType === "touch" &&
          latest.current.boxSelect &&
          !latest.current.draft;
        if (event.pointerType !== "touch" || touchBox)
          event.stopImmediatePropagation();
        if (!event.isPrimary && event.pointerType === "touch") {
          if (press?.event.pointerType === "touch") press.dragged = true;
          return;
        }
        if (press || !event.isPrimary || event.button > 2) return;
        setContext(null);
        canvas.focus({ preventScroll: true });
        const start = point(event);
        const p = latest.current;
        const hit =
          !p.draft && !p.boxSelect && event.button === 0
            ? cast(event)[0]
            : undefined;
        const brick = hit ? brickId(hit.object) : undefined;
        press = {
          event,
          start,
          previous: start,
          dragged: false,
          space,
          brick,
          box: !p.draft && (p.boxSelect || !brick),
        };
        if (space) spaceUsed = true;
        if (event.pointerType !== "touch" || touchBox)
          canvas.setPointerCapture(event.pointerId);
        if (event.button === 1) event.preventDefault();
      };
      const pointerMove = (event: PointerEvent) => {
        lastCursor = { clientX: event.clientX, clientY: event.clientY };
        if (!press) {
          move(event);
          return;
        }
        if (event.pointerId !== press.event.pointerId) return;
        const end = point(event);
        press.dragged ||= crossedDragThreshold(press.start, end);
        if (!press.dragged) return;
        const action = mouseAction(press.event, press.space, true);
        if (event.pointerType === "touch" && !latest.current.boxSelect) return;
        const dx = end.x - press.previous.x,
          dy = end.y - press.previous.y;
        press.previous = end;
        if (action === "pan") controls.pan(dx, dy);
        if (action === "orbit") {
          const scale = (2 * Math.PI) / Math.max(canvas.clientHeight, 1);
          controls.rotateLeft(dx * scale);
          controls.rotateUp(dy * scale);
        }
        if (action === "select" && press.box) {
          const rect = el.getBoundingClientRect();
          setSelectionRect({
            left: Math.min(press.start.x, end.x) - rect.left,
            top: Math.min(press.start.y, end.y) - rect.top,
            width: Math.abs(end.x - press.start.x),
            height: Math.abs(end.y - press.start.y),
          });
        } else if (action === "select") move(event);
      };
      const pointerUp = (event: PointerEvent) => {
        const gesture = press;
        if (!gesture || gesture.event.pointerId !== event.pointerId) return;
        press = undefined;
        setSelectionRect(null);
        lastCursor = { clientX: event.clientX, clientY: event.clientY };
        const end = point(event);
        const dragged =
          gesture.dragged || crossedDragThreshold(gesture.start, end);
        const action = mouseAction(gesture.event, gesture.space, dragged);
        const p = latest.current;
        if (action === "context") {
          if (p.draft) {
            p.onCancelPlacement();
            track("viewport_placement_canceled");
          } else {
            const hit = cast(event)[0],
              rect = el.getBoundingClientRect();
            contextCursor.current = lastCursor;
            setContext({
              x: Math.max(4, Math.min(end.x - rect.left, rect.width - 172)),
              y: Math.max(4, Math.min(end.y - rect.top, rect.height - 126)),
              brick: hit ? brickId(hit.object) : undefined,
            });
            track("viewport_context_opened");
          }
        } else if (action === "select") {
          const multiple =
            gesture.event.ctrlKey ||
            gesture.event.metaKey ||
            gesture.event.shiftKey;
          if (dragged && event.pointerType === "touch" && !p.boxSelect) return;
          if (dragged && gesture.box && !p.draft)
            p.onSelectBox(
              idsInRectangle(
                model.children,
                camera,
                el.getBoundingClientRect(),
                gesture.start,
                end,
              ),
              multiple,
            );
          else if (dragged && gesture.brick && !p.draft)
            p.onPickUp(gesture.brick);
          else if (!dragged && p.draft) placeAt(event);
          else if (!dragged) {
            const hit = cast(event)[0];
            p.onSelect(hit ? (brickId(hit.object) ?? null) : null, multiple);
          }
        }
      };
      const pointerCancel = (event: PointerEvent) => {
        if (press?.event.pointerId !== event.pointerId) return;
        press = undefined;
        setSelectionRect(null);
      };
      const blockContext = (event: MouseEvent) => event.preventDefault();
      const keyDown = (event: KeyboardEvent) => {
        if (event.code !== "Space" || document.activeElement !== canvas) return;
        event.preventDefault();
        if (event.repeat) return;
        space = true;
        spaceUsed = false;
      };
      const keyUp = (event: KeyboardEvent) => {
        if (event.code !== "Space" || !space) return;
        space = false;
        if (
          !spaceUsed &&
          !press &&
          lastCursor &&
          latest.current.draft &&
          document.activeElement === canvas
        )
          placeAt(lastCursor);
      };
      const clearSpace = () => {
        space = false;
      };
      const lost = () => {
        setFailed(true);
        latest.current.onError(
          "The 3D context was lost. Save your project and reload.",
        );
      };
      renderer.domElement.addEventListener("webglcontextlost", lost);
      canvas.addEventListener("pointermove", pointerMove);
      canvas.addEventListener("pointerdown", pointerDown, true);
      renderer.domElement.addEventListener("pointerup", pointerUp);
      canvas.addEventListener("pointercancel", pointerCancel);
      canvas.addEventListener("lostpointercapture", pointerCancel);
      canvas.addEventListener("contextmenu", blockContext);
      canvas.addEventListener("blur", clearSpace);
      window.addEventListener("keydown", keyDown);
      window.addEventListener("keyup", keyUp);
      window.addEventListener("blur", clearSpace);
      const resize = new ResizeObserver(() => {
        const w = el.clientWidth,
          h = el.clientHeight;
        renderer.setSize(w, h);
        camera.aspect = w / Math.max(h, 1);
        camera.updateProjectionMatrix();
        frame();
      });
      resize.observe(el);
      let animation = 0;
      const render = () => {
        animation = requestAnimationFrame(render);
        controls.update();
        if (renderDirty) {
          renderer.render(scene, camera);
          renderDirty = false;
        }
      };
      render();
      frame();
      return () => {
        cancelAnimationFrame(animation);
        resize.disconnect();
        controls.removeEventListener("change", changed);
        controls.dispose();
        renderer.domElement.removeEventListener("webglcontextlost", lost);
        canvas.removeEventListener("pointermove", pointerMove);
        canvas.removeEventListener("pointerdown", pointerDown, true);
        renderer.domElement.removeEventListener("pointerup", pointerUp);
        canvas.removeEventListener("pointercancel", pointerCancel);
        canvas.removeEventListener("lostpointercapture", pointerCancel);
        canvas.removeEventListener("contextmenu", blockContext);
        canvas.removeEventListener("blur", clearSpace);
        window.removeEventListener("keydown", keyDown);
        window.removeEventListener("keyup", keyUp);
        window.removeEventListener("blur", clearSpace);
        disposeObject(scene);
        renderer.dispose();
        el.removeChild(renderer.domElement);
        engine.current = null;
      };
    }, []);
    useEffect(() => {
      engine.current?.rebuild();
    }, [
      props.bricks,
      props.library,
      props.selected,
      props.draft,
      props.grid,
      props.step,
      props.collision,
      props.snap,
      props.gridSize,
      props.boxSelect,
    ]);
    return (
      <div
        ref={container}
        className={`viewport ${props.draft || props.boxSelect ? "placing" : ""}`}
        data-testid="viewport"
      >
        {context && (
          <div
            className="viewport-context"
            style={{ left: context.x, top: context.y }}
            role="group"
            aria-label="Viewport actions"
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setContext(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.stopPropagation();
                setContext(null);
                engine.current?.renderer.domElement.focus({
                  preventScroll: true,
                });
              }
            }}
          >
            <button
              ref={contextFirst}
              onClick={() => {
                engine.current?.panToCursor(contextCursor.current ?? undefined);
                track("viewport_context_action", { action: "pan_to_cursor" });
                setContext(null);
              }}
            >
              Pan to cursor
            </button>
            <button
              onClick={() => {
                frame();
                track("viewport_context_action", {
                  action: "reset_camera_origin",
                });
                setContext(null);
              }}
            >
              Reset camera origin
            </button>
            {context.brick && (
              <button
                onClick={() => {
                  props.onPickUp(context.brick!);
                  setContext(null);
                }}
              >
                Move part
              </button>
            )}
          </div>
        )}
        {selectionRect && (
          <div className="selection-rectangle" style={selectionRect} />
        )}
        {props.boxSelect && (
          <div className="box-select-hint">
            Drag a box · Ctrl or ⌘ adds to selection
          </div>
        )}
        {failed && (
          <div className="graphics-error">
            WebGL is unavailable. Enable hardware acceleration to use the 3D
            workspace. You can still save your project.
          </div>
        )}
      </div>
    );
  },
);
