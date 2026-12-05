import { createDeskThing } from "@deskthing/client"
import { SongData, SocketData, DEVICE_CLIENT } from "@deskthing/types"
import { ToClientTypes, ToServerTypes } from "@shared/transitTypes"
import { MusicContextType, MusicContext } from "@src/contexts/MusicContext"
import { ReactNode, useState, useCallback, useEffect, useMemo } from "react"

const DeskThing = createDeskThing<ToClientTypes, ToServerTypes>()

export const MusicProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentSong, setCurrentSong] = useState<SongData | null>(null);
  const [backgroundColor, setBackgroundColor] = useState<string>('');

  // Previously a 1 s interval advanced a `progress` value in this context.
  // Nothing displays it, but every tick re-rendered the whole player (text,
  // artwork, panels) on the Car Thing's slow CPU. Progress is now simply the
  // last value Spotify reported; a progress bar should compute its own time.
  const handleMusic = useCallback((data: SocketData) => {
    const song = data.payload as SongData;
    if (!song) return;
    setCurrentSong((prev) => {
      // Partial updates (e.g. a thumbnail only) are merged into the current song.
      const next = prev && (song as Partial<SongData>).track_name === undefined ? ({ ...prev, ...song } as SongData) : song;
      return next;
    });
    if (song?.color) {
      setBackgroundColor(song.color.rgb);
    }
  }, []);

  useEffect(() => {
    const removeListener = DeskThing.on(DEVICE_CLIENT.MUSIC, handleMusic);

    DeskThing.getMusic().then(songData => {
      if (songData) {
        setCurrentSong((prev) => prev ?? songData);
        if (songData.color) setBackgroundColor((prev) => prev || songData.color!.rgb);
      }
    });

    return () => {
      removeListener();
    };
  }, [handleMusic]);

  const contextValue: MusicContextType = useMemo(() => ({
    currentSong,
    backgroundColor,
    progress: currentSong?.track_progress ?? 0,
    isProgressTracking: false,
  }), [currentSong, backgroundColor]);

  return (
    <MusicContext.Provider value={contextValue}>
      {children}
    </MusicContext.Provider>
  );
};
