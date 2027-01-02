# What an app for macOS or iOS is built with beside its window, by the parts it `uses`. The build scripts of both read this file:
# it adds to `c`, the words for the compiler, and to `more`, the files and frameworks. `here` is the folder of the system. `extra` are files for the app itself.
apple=platform/apple
case " $uses " in *" space "*) blood=("${blood[@]/#z/s}") ;; esac # a space is a lot to compute, see "Size" in docs/guide.md
# What only some apps use of packages/flodd/extras/device/device.blood.
case " $uses " in *" all "*|*" share "*|*" file "*|*" photo "*|*" note "*|*" reminder "*) uses="$uses device" ;; esac
case " $uses " in *" all "*|*" pick "*|*" clip "*|*" buzz "*|*" awake "*|*" full "*|*" sound "*|*" socket "*|*" keys "*|*" back "*|*" online "*) uses="$uses gear" ;; esac
if [ "${uses/ device/}" != "$uses" ]; then c+=(-DDEVICE); more+=("$here"/device.m "$apple/share.m" "$apple/notes.m" "$apple/photos.m" -framework AVFoundation -framework UniformTypeIdentifiers -framework UserNotifications); fi
if [ "${uses/ gear/}" != "$uses" ]; then c+=(-DGEAR); more+=("$here/gear_window.m" "$apple/gear.m" -framework AVFoundation -framework CoreMedia -framework UniformTypeIdentifiers -framework Network); fi
case " $uses " in *" all "*|*" sound "*) c+=(-DSOUNDS) ;; esac
case " $uses " in *" all "*|*" held "*|*" rumble "*) c+=(-DHOLDS); more+=("$desk/held.c" "$apple/held.m" -framework GameController) ;; esac
case " $uses " in *" all "*|*" asset "*) c+=(-DASSETS) ;; esac
case " $uses " in *" all "*|*" rumble "*) c+=(-DRUMBLES); more+=(-framework CoreHaptics) ;; esac
case " $uses " in *" all "*|*" view "*) c+=(-DVIEW); more+=("$apple/views.m" -framework AVKit -framework AVFoundation -framework CoreMedia -framework WebKit) ;; esac
case " $uses " in *" all "*|*" place "*|*" exact "*) c+=(-DPLACES); more+=("$apple/where.m" -framework CoreLocation) ;; esac
case " $uses " in *" all "*|*" scan "*) c+=(-DSCANS); more+=("$here/scan_window.m" "$apple/scan.m" -framework AVFoundation) ;; esac
case " $uses " in *" all "*|*" secret "*) c+=(-DSECRETS); more+=("$apple/secrets.m" -framework Security) ;; esac
case " $uses " in *" all "*|*" prove "*) c+=(-DPROVES); more+=("$apple/prove.m" -framework LocalAuthentication) ;; esac
case " $uses " in *" all "*|*" enter "*) c+=(-DENTERS); more+=("$apple/enter.m" -framework AuthenticationServices -framework Security) ;; esac
case " $uses " in *" all "*|*" stream "*) c+=(-DSTREAMS) ;; esac
case " $uses " in *" all "*|*" space "*) c+=(-DSPACE) ;; esac
for part in surfaces shade figures crowds built sky mirrors lamps bloom sprays samples sprites; do case " $uses " in *" all "*|*" $part "*) c+=("-D$(echo $part | tr a-z A-Z)") ;; esac; done
case " $uses " in *" all "*|*" effect "*) c+=(-DEFFECT) ;; esac
case " $uses " in *" all "*|*" looks "*) c+=(-DLOOKS) ;; esac
case " $uses " in *" all "*|*" behind "*) c+=(-DBEHIND) ;; esac
case " $uses " in *" all "*|*" talk "*) case " $uses " in *" all "*|*" view "*) c+=(-DTALKS) ;; esac ;; esac
case " $uses " in *" all "*|*" record "*) c+=(-DRECORDS); more+=("$apple/record.m" -framework AVFoundation) ;; esac
# Falling solids and `compute` use the core from other threads. In a development build the solids stay on the main one.
extra=; case " $uses " in *" matter "*) c+=(-DMATTER); extra="platform/matter/embed_matter.blood platform/matter/embed_crew.blood" ;; esac
if [ -n "${DEV:-}" ] && grep -q '^fn compute(' examples/"$name"/*.blood; then uses="$uses compute"; fi
case " $uses " in *" compute "*) c+=(-DCOMPUTES); more+=("$desk/compute.c"); extra="$extra platform/compute/embed_compute.blood" ;; esac
