package dev.flodd;

/**
 * Code of an app or a package for {@code w.call("NAME.what", ..)}. NAME is the class, which lies in a file of the same name in the folder
 * {@code android/} and has a constructor without parameters. It is made at the first call and lives as long as the activity.
 */
public interface Native {
    /** Runs on the main thread. Work that takes long goes to a thread of its own; every method of {@code call} may be used from there. */
    void call(Call call) throws Exception;
}
