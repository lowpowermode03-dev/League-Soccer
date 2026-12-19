#ifndef _HPP_LOG
#define _HPP_LOG

#include "defines.hpp"

namespace blunted {

enum e_LogType { e_Notice, e_Warning, e_Error, e_FatalError };

#ifdef LEAGUE_SOCCER_PORTABLE
// Small, allocation-free logging boundary for math and other reusable code.
// Notice messages are suppressed because simulation ticks must not perform
// console I/O. Invalid fatal math operations still fail immediately.
inline void LogOpen() {}
inline void LogClose() {}

inline void Log(e_LogType logType, const std::string& className, const std::string& methodName,
                const std::string& message) {
  if (logType == e_Notice)
    return;

  const char* level = logType == e_FatalError ? "FATAL" :
                      logType == e_Error ? "ERROR" : "WARNING";
  std::fprintf(stderr, "[%s] in [%s::%s]: %s\n", level, className.c_str(), methodName.c_str(),
               message.c_str());
  if (logType == e_FatalError)
    std::abort();
}
#else
typedef boost::signals2::signal<void(e_LogType, std::string, std::string, std::string)>
    signal_LogCallback;

void LogOpen();
void LogClose();

boost::signals2::connection BindLog(const signal_LogCallback::slot_type& slot);

void Log(e_LogType logType, const std::string& className, const std::string& methodName,
         const std::string& message);
#endif

}  // namespace blunted

#endif
